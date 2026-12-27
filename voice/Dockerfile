FROM python:3.11-slim-bookworm
# The processor-only build of PyTorch is several gigabytes smaller.
RUN pip install --no-cache-dir torch==2.6.0 torchaudio==2.6.0 --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir chatterbox-tts==0.1.7 "setuptools<81"
WORKDIR /voice
COPY server.py .
RUN useradd -m speaker && mkdir /models && chown speaker:speaker /models
USER speaker
ENV HF_HOME=/models PYTHONUNBUFFERED=1
EXPOSE 8000
CMD ["python", "server.py"]
