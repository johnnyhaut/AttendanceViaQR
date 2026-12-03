terraform {
  required_version = ">= 1.9"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }

  # Same state bucket as your library-api project, different key.
  # Backend blocks cannot use variables, so edit these by hand if needed.
  backend "s3" {
    bucket = "itcc-tfstate-jjh128"
    key    = "attendance-via-qr/terraform.tfstate"
    region = "us-east-1"
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      project = "attendance-via-qr"
    }
  }
}

data "aws_caller_identity" "current" {}

locals {
  name       = var.project_name
  account_id = data.aws_caller_identity.current.account_id
}
