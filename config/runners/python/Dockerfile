# Python runner on Debian (ADR 0008, ADR 0014). Build it once on the machine that runs the gates:
#   docker build -t aisdlc/python:2 config/runners/python
#
# Debian 13's Python 3.13, uv from the official release (checked against its published SHA-256), and ruff and mypy
# installed by uv at pinned versions, so the linters run without network and give the same answer every time.
# coverage.py is installed the same way with pytest in its environment, so `coverage run -m pytest` measures a
# repository's pytest tests for SonarQube without the repository becoming a Python project.
FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0

ARG UV_VERSION=0.13.12
ARG UV_SHA256=0bc2e0afabc7791518b20545e54bc5dec8c401b4063ce4b5060133a73210f8ee
ARG RUFF_VERSION=0.17.6
ARG MYPY_VERSION=2.4.1
ARG COVERAGE_VERSION=7.18.0
ARG PYTEST_VERSION=9.2.0

ENV UV_TOOL_DIR=/opt/uv/tools \
    UV_TOOL_BIN_DIR=/usr/local/bin \
    UV_PYTHON=/usr/bin/python3 \
    UV_PYTHON_DOWNLOADS=never \
    UV_LINK_MODE=copy

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl python3 \
 && curl -fsSL -o /tmp/uv.tar.gz \
      "https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/uv-x86_64-unknown-linux-gnu.tar.gz" \
 && echo "${UV_SHA256}  /tmp/uv.tar.gz" | sha256sum -c - \
 && tar -xzf /tmp/uv.tar.gz -C /tmp \
 && install -m 755 /tmp/uv-x86_64-unknown-linux-gnu/uv /tmp/uv-x86_64-unknown-linux-gnu/uvx /usr/local/bin/ \
 && rm -rf /tmp/uv.tar.gz /tmp/uv-x86_64-unknown-linux-gnu \
 && UV_CACHE_DIR=/tmp/uv-build-cache uv tool install "ruff==${RUFF_VERSION}" \
 && UV_CACHE_DIR=/tmp/uv-build-cache uv tool install "mypy==${MYPY_VERSION}" \
 && UV_CACHE_DIR=/tmp/uv-build-cache uv tool install "coverage==${COVERAGE_VERSION}" --with "pytest==${PYTEST_VERSION}" \
 && rm -rf /tmp/uv-build-cache \
 && apt-get purge -y curl && apt-get autoremove -y \
 && rm -rf /var/lib/apt/lists/*

# The root file system is read-only at run time: caches go to /tmp or to the cache volume in runners.yaml.
ENV UV_CACHE_DIR=/root/.cache/uv \
    RUFF_CACHE_DIR=/tmp/ruff-cache \
    MYPY_CACHE_DIR=/tmp/mypy-cache
