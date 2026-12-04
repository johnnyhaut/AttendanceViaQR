from __future__ import annotations

import base64
import csv
import hashlib
import hmac
import io
import json
import logging
import os
import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import boto3
from botocore.exceptions import ClientError
from botocore.config import Config

REPORT_TOPIC_ARN = os.environ.get("REPORT_TOPIC_ARN", "")

LOGGER = logging.getLogger()
LOGGER.setLevel(os.getenv("LOG_LEVEL", "INFO"))

TABLE_NAME = os.environ["TABLE_NAME"]
REPORT_BUCKET = os.environ["REPORT_BUCKET"]
QR_SIGNING_SECRET = os.environ["QR_SIGNING_SECRET"].encode("utf-8")

DYNAMODB = boto3.resource("dynamodb")
TABLE = DYNAMODB.Table(TABLE_NAME)
S3 = boto3.client("s3", config=Config(signature_version="s3v4"))
SNS = boto3.client("sns")

class ApiError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def _response(status: int, body: Any) -> dict[str, Any]:
    return {
        "statusCode": status,
        "headers": {"content-type": "application/json"},
        "body": json.dumps(body, separators=(",", ":")),
    }


def _body(event: dict[str, Any]) -> dict[str, Any]:
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode("utf-8")
    try:
        value = json.loads(raw)
    except json.JSONDecodeError as error:
        raise ApiError(400, "The request body must be valid JSON.") from error
    if not isinstance(value, dict):
        raise ApiError(400, "The request body must be a JSON object.")
    return value


def _claims(event: dict[str, Any]) -> dict[str, Any]:
    return (
        event.get("requestContext", {})
        .get("authorizer", {})
        .get("jwt", {})
        .get("claims", {})
    )


def _subject(event: dict[str, Any]) -> str:
    subject = _claims(event).get("sub")
    if not subject:
        raise ApiError(401, "Authentication is required.")
    return str(subject)

def _groups(event: dict[str, Any]) -> set[str]:
    # API Gateway HTTP APIs pass array claims as a string like "[teachers]" or "[a b]"
    raw = _claims(event).get("cognito:groups", "")
    if isinstance(raw, list):
        return {str(group) for group in raw}
    return {group for group in str(raw).strip("[]").replace(",", " ").split() if group}


def _require_teacher(event: dict[str, Any]) -> None:
    if "teachers" not in _groups(event):
        raise ApiError(403, "This action is only available to teachers.")

def _now_iso() -> str:
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


def _secret() -> bytes:
    return QR_SIGNING_SECRET


def _base64url(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def _decode_base64url(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def _sign_token(payload: dict[str, Any]) -> str:
    encoded = _base64url(json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8"))
    signature = _base64url(hmac.new(_secret(), encoded.encode("ascii"), hashlib.sha256).digest())
    return f"{encoded}.{signature}"


def _verify_token(token: str) -> dict[str, Any]:
    try:
        encoded, supplied_signature = token.split(".", 1)
        expected_signature = _base64url(
            hmac.new(_secret(), encoded.encode("ascii"), hashlib.sha256).digest()
        )
        if not hmac.compare_digest(supplied_signature, expected_signature):
            raise ValueError("signature")
        payload = json.loads(_decode_base64url(encoded))
        if int(payload["exp"]) < int(time.time()):
            raise ApiError(410, "This check-in code has expired.")
        return payload
    except ApiError:
        raise
    except (KeyError, TypeError, ValueError, json.JSONDecodeError) as error:
        raise ApiError(400, "The check-in token is invalid.") from error


def _course_for_owner(owner_sub: str, course_id: str) -> dict[str, Any]:
    item = TABLE.get_item(
        Key={"PK": f"USER#{owner_sub}", "SK": f"COURSE#{course_id}"},
        ConsistentRead=True,
    ).get("Item")
    if not item:
        raise ApiError(404, "Course not found.")
    return item


def _list_classes(event: dict[str, Any]) -> dict[str, Any]:
    _require_teacher(event)
    owner_sub = _subject(event)
    result = TABLE.query(
        KeyConditionExpression="PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues={":pk": f"USER#{owner_sub}", ":prefix": "COURSE#"},
        ConsistentRead=True,
    )
    courses = [
        {
            "id": item["course_id"],
            "code": item["code"],
            "name": item["name"],
            "schedule": item.get("schedule", ""),
            "createdAt": item["created_at"],
        }
        for item in result.get("Items", [])
    ]
    courses.sort(key=lambda item: item["createdAt"])
    return {"courses": courses}


def _create_class(event: dict[str, Any]) -> dict[str, Any]:
    _require_teacher(event)
    owner_sub = _subject(event)
    body = _body(event)
    code = str(body.get("code", "")).strip()[:24]
    name = str(body.get("name", "")).strip()[:120]
    schedule = str(body.get("schedule", "")).strip()[:120]
    if not code or not name:
        raise ApiError(400, "Course code and name are required.")

    course_id = uuid.uuid4().hex[:12]
    created_at = _now_iso()
    TABLE.put_item(
        Item={
            "PK": f"USER#{owner_sub}",
            "SK": f"COURSE#{course_id}",
            "item_type": "COURSE",
            "course_id": course_id,
            "owner_sub": owner_sub,
            "code": code,
            "name": name,
            "schedule": schedule,
            "created_at": created_at,
        },
        ConditionExpression="attribute_not_exists(PK) AND attribute_not_exists(SK)",
    )
    return {
        "course": {
            "id": course_id,
            "code": code,
            "name": name,
            "schedule": schedule,
            "createdAt": created_at,
        }
    }


def _create_session(event: dict[str, Any], course_id: str) -> dict[str, Any]:
    _require_teacher(event)
    owner_sub = _subject(event)
    course = _course_for_owner(owner_sub, course_id)
    body = _body(event)
    try:
        duration = max(60, min(900, int(body.get("durationSeconds", 180))))
    except (TypeError, ValueError) as error:
        raise ApiError(400, "durationSeconds must be a number.") from error

    session_id = uuid.uuid4().hex[:16]
    now = datetime.now(UTC)
    expires_at = now + timedelta(seconds=duration)
    expires_epoch = int(expires_at.timestamp())
    token = _sign_token({"cid": course_id, "sid": session_id, "exp": expires_epoch})
    TABLE.put_item(
        Item={
            "PK": f"COURSE#{course_id}",
            "SK": f"SESSION#{session_id}",
            "item_type": "SESSION",
            "session_id": session_id,
            "course_id": course_id,
            "owner_sub": owner_sub,
            "course_code": course["code"],
            "course_name": course["name"],
            "created_at": now.isoformat().replace("+00:00", "Z"),
            "expires_at": expires_at.isoformat().replace("+00:00", "Z"),
            "expires_epoch": expires_epoch,
            "ttl": expires_epoch + 60 * 60 * 24 * 90,
        }
    )
    return {
        "session": {
            "id": session_id,
            "courseId": course_id,
            "courseCode": course["code"],
            "courseName": course["name"],
            "token": token,
            "expiresAt": expires_at.isoformat().replace("+00:00", "Z"),
            "durationSeconds": duration,
        }
    }


def _list_sessions(event: dict[str, Any], course_id: str) -> dict[str, Any]:
    _require_teacher(event)
    owner_sub = _subject(event)
    _course_for_owner(owner_sub, course_id)
    result = TABLE.query(
        KeyConditionExpression="PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues={":pk": f"COURSE#{course_id}", ":prefix": "SESSION#"},
        ConsistentRead=True,
    )
    sessions = []
    for item in result.get("Items", []):
        sessions.append(
            {
                "id": item["session_id"],
                "courseId": item["course_id"],
                "courseCode": item["course_code"],
                "courseName": item["course_name"],
                "token": _sign_token(
                    {"cid": item["course_id"], "sid": item["session_id"], "exp": int(item["expires_epoch"])}
                ),
                "createdAt": item["created_at"],
                "expiresAt": item["expires_at"],
                "durationSeconds": max(
                    0,
                    int(
                        (
                            datetime.fromisoformat(item["expires_at"].replace("Z", "+00:00"))
                            - datetime.fromisoformat(item["created_at"].replace("Z", "+00:00"))
                        ).total_seconds()
                    ),
                ),
            }
        )
    sessions.sort(key=lambda item: item["createdAt"], reverse=True)
    return {"sessions": sessions}


def _session(course_id: str, session_id: str) -> dict[str, Any]:
    item = TABLE.get_item(
        Key={"PK": f"COURSE#{course_id}", "SK": f"SESSION#{session_id}"},
        ConsistentRead=True,
    ).get("Item")
    if not item:
        raise ApiError(404, "Attendance session not found.")
    return item


def _attendance(event: dict[str, Any], session_id: str) -> dict[str, Any]:
    _require_teacher(event)
    owner_sub = _subject(event)
    course_id = (event.get("queryStringParameters") or {}).get("courseId")
    if not course_id:
        raise ApiError(400, "courseId is required.")
    session = _session(course_id, session_id)
    if session["owner_sub"] != owner_sub:
        raise ApiError(403, "You do not own this attendance session.")
    result = TABLE.query(
        KeyConditionExpression="PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues={":pk": f"SESSION#{session_id}", ":prefix": "ATTENDANCE#"},
        ConsistentRead=True,
    )
    records = [
        {
            "studentId": item["student_id"],
            "studentName": item["student_name"],
            "studentEmail": item.get("student_email", ""),
            "checkedInAt": item["checked_in_at"],
            "status": item.get("status", "Present"),
        }
        for item in result.get("Items", [])
    ]
    records.sort(key=lambda item: item["checkedInAt"])
    return {"records": records}


def _check_in(event: dict[str, Any]) -> dict[str, Any]:
    student_sub = _subject(event)
    claims = _claims(event)
    body = _body(event)
    token = str(body.get("token", ""))
    student_id = str(body.get("studentId", "")).strip()[:40]
    student_name = str(body.get("studentName") or claims.get("name") or claims.get("email") or "").strip()[:120]
    if not token or not student_id or not student_name:
        raise ApiError(400, "Token, student ID, and student name are required.")

    payload = _verify_token(token)
    course_id = str(payload["cid"])
    session_id = str(payload["sid"])
    session = _session(course_id, session_id)
    if int(session["expires_epoch"]) < int(time.time()):
        raise ApiError(410, "This attendance session has expired.")

    checked_in_at = _now_iso()
    try:
        TABLE.put_item(
            Item={
                "PK": f"SESSION#{session_id}",
                "SK": f"ATTENDANCE#{student_sub}",
                "item_type": "ATTENDANCE",
                "session_id": session_id,
                "course_id": course_id,
                "student_sub": student_sub,
                "student_id": student_id,
                "student_name": student_name,
                "student_email": str(claims.get("email", "")),
                "checked_in_at": checked_in_at,
                "status": "Present",
                "ttl": int(session["expires_epoch"]) + 60 * 60 * 24 * 365,
            },
            ConditionExpression="attribute_not_exists(PK) AND attribute_not_exists(SK)",
        )
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            raise ApiError(409, "You have already checked in to this session.") from error
        raise
    return {
        "attendance": {
            "sessionId": session_id,
            "courseCode": session["course_code"],
            "courseName": session["course_name"],
            "checkedInAt": checked_in_at,
            "studentName": student_name,
        }
    }
    
def _notify_report_ready(key: str, records: list[dict[str, Any]]) -> None:
    if not REPORT_TOPIC_ARN:
        return
    sessions = {item.get("session_id") for item in records}
    students = {item.get("student_id") for item in records}
    url = S3.generate_presigned_url(
        "get_object",
        Params={"Bucket": REPORT_BUCKET, "Key": key},
        ExpiresIn=60 * 60 * 24 * 7,
    )
    message = (
        "Your weekly attendance report is ready.\n\n"
        f"Check-ins: {len(records)}\n"
        f"Sessions: {len(sessions)}\n"
        f"Unique students: {len(students)}\n\n"
        f"Download the CSV (this link works for a limited time):\n{url}\n\n"
        f"Stored at: s3://{REPORT_BUCKET}/{key}"
    )
    SNS.publish(
        TopicArn=REPORT_TOPIC_ARN,
        Subject="Weekly attendance report is ready",
        Message=message,
    )

def _scheduled_report() -> dict[str, Any]:
    result = TABLE.scan(
        FilterExpression="item_type = :item_type",
        ExpressionAttributeValues={":item_type": "ATTENDANCE"},
    )
    records = result.get("Items", [])
    while result.get("LastEvaluatedKey"):
        result = TABLE.scan(
            ExclusiveStartKey=result["LastEvaluatedKey"],
            FilterExpression="item_type = :item_type",
            ExpressionAttributeValues={":item_type": "ATTENDANCE"},
        )
        records.extend(result.get("Items", []))

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["course_id", "session_id", "student_id", "student_name", "email", "checked_in_at", "status"])
    for item in sorted(records, key=lambda value: value.get("checked_in_at", "")):
        writer.writerow(
            [
                item.get("course_id", ""),
                item.get("session_id", ""),
                item.get("student_id", ""),
                item.get("student_name", ""),
                item.get("student_email", ""),
                item.get("checked_in_at", ""),
                item.get("status", ""),
            ]
        )

    report_date = datetime.now(UTC).date().isoformat()
    key = f"weekly/{report_date}/attendance.csv"
    S3.put_object(
        Bucket=REPORT_BUCKET,
        Key=key,
        Body=buffer.getvalue().encode("utf-8"),
        ContentType="text/csv",
        ServerSideEncryption="AES256",
    )
    LOGGER.info("Generated report %s with %d records", key, len(records))
    _notify_report_ready(key, records)
    return {"reportKey": key, "recordCount": len(records)}


def _route(event: dict[str, Any]) -> dict[str, Any]:
    request = event.get("requestContext", {}).get("http", {})
    method = request.get("method", "")
    path = request.get("path", "")

    if method == "OPTIONS":
        return {"statusCode": 204, "body": ""}
    if method == "GET" and path == "/health":
        TABLE.get_item(Key={"PK": "SYSTEM", "SK": "HEALTH"})
        return _response(200, {"status": "ok", "service": "presently-api"})
    if method == "GET" and path == "/me":
        claims = _claims(event)
        return _response(200, {"sub": _subject(event), "email": claims.get("email"), "groups":sorted(_groups(event))},)
    if method == "GET" and path == "/classes":
        return _response(200, _list_classes(event))
    if method == "POST" and path == "/classes":
        return _response(201, _create_class(event))
    if method == "POST" and path.startswith("/courses/") and path.endswith("/sessions"):
        course_id = path.removeprefix("/courses/").removesuffix("/sessions").strip("/")
        return _response(201, _create_session(event, course_id))
    if method == "GET" and path.startswith("/courses/") and path.endswith("/sessions"):
        course_id = path.removeprefix("/courses/").removesuffix("/sessions").strip("/")
        return _response(200, _list_sessions(event, course_id))
    if method == "GET" and path.startswith("/sessions/") and path.endswith("/attendance"):
        session_id = path.removeprefix("/sessions/").removesuffix("/attendance").strip("/")
        return _response(200, _attendance(event, session_id))
    if method == "POST" and path == "/checkins":
        return _response(201, _check_in(event))
    raise ApiError(404, "Route not found.")


def handler(event: dict[str, Any], _context: Any) -> dict[str, Any]:
    """Dispatch HTTP API requests and EventBridge Scheduler invocations."""
    try:
        if event.get("source") == "aws.scheduler" or event.get("detail", {}).get("action") == "weekly-report":
            return _scheduled_report()
        return _route(event)
    except ApiError as error:
        return _response(error.status, {"message": error.message})
    except Exception:
        LOGGER.exception("Unhandled request failure")
        return _response(500, {"message": "The service could not complete the request."})
