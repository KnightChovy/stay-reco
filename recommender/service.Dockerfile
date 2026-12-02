# The recommender as an HTTP service (service.py), for a host where the API has no Python beside it (Render).
# Build context: this folder. Unlike Dockerfile (the nightly train.py), it needs no paper folder: scoring does not
# evaluate.
#   docker build -f recommender/service.Dockerfile -t stayreco-recommender-service recommender
FROM python:3.11-slim AS builder
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends build-essential \
    && rm -rf /var/lib/apt/lists/* && python -m venv /venv
ENV PATH="/venv/bin:$PATH"
COPY pyproject.toml *.py ./
RUN pip install --no-cache-dir numpy==1.26.4 Cython==3.0.12 setuptools wheel \
    && pip install --no-cache-dir --no-build-isolation .

FROM python:3.11-slim
COPY --from=builder /venv /venv
ENV SURPRISE_DATA_FOLDER=/tmp/stayreco-surprise PORT=8000
USER nobody
EXPOSE 8000
ENTRYPOINT ["/venv/bin/python", "-u", "-m", "service"]
