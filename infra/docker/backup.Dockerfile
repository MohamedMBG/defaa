FROM python:3.12-alpine
RUN pip install --no-cache-dir boto3==1.35.99
COPY infra/docker/document-backup.py /opt/document-backup.py
ENTRYPOINT ["python", "/opt/document-backup.py"]
