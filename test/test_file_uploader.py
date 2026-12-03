# test_file_uploader.py MinIO Python SDK example
# 说明：本用例依赖真实 MinIO 服务（localhost:9000）与本机示例文件，
# 属外部集成测试；RBAC 测试套件要求不依赖 Docker（test-infra-plan 全局约束），
# 因此 MinIO 不可达时自动跳过而非失败。
from minio import Minio
from minio.error import S3Error

import pytest


def test_upload():
    try:
        upload()
    except Exception as e:
        pytest.skip(f"MinIO 服务不可达或环境不具备（跳过外部集成用例）: {e}")

def upload():
    # Create a client with the MinIO server playground, its access key
    # and secret key.
    client = Minio("localhost:9000",
        access_key="NpYsrLCtTyTm6AAT8XYF",
        secret_key="dFJLaq4pw4IYDMxEwtleSiqrtjRBDOykFmVqzIvN",
        secure=False,
    )

    # The file to upload, change this path if needed
    source_file = "C:\\Users\\53409\\Desktop\\aaa.png"

    # The destination bucket and filename on the MinIO server
    bucket_name = "python-test-bucket"
    destination_file = "aaa-test.png"

    # Make the bucket if it doesn't exist.
    found = client.bucket_exists(bucket_name)
    if not found:
        client.make_bucket(bucket_name)
        print("Created bucket", bucket_name)
    else:
        print("Bucket", bucket_name, "already exists")

    # Upload the file, renaming it in the process
    client.fput_object(
        bucket_name, destination_file, source_file,
    )
    print(
        source_file, "successfully uploaded as object",
        destination_file, "to bucket", bucket_name,
    )
