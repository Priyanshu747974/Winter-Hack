"""All boto3 code lives in this package. Business services depend only on the
protocols defined here (SpeechSynthesizer, NotificationGateway, AudioStore), so
MOCK and REAL implementations are interchangeable and S3 can replace local disk
without touching the voice logic."""
