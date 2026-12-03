# SonarScanner CLI runner on Debian (ADR 0008). Build it once on the machine that runs the gates:
#   docker build -t aisdlc/sonar-scanner:1 config/runners/sonar-scanner
#
# The official linux-x64 distribution bundles its own Java runtime, so only unzip and CA certificates are needed.
# The download is checked against the SHA-256 published next to it on binaries.sonarsource.com.
FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0

ARG SCANNER_VERSION=8.5.0.16571
ARG SCANNER_SHA256=62a200079f5ed38682e59ce5fb507f75b7a3c8dd672cfaf647be15a2406422cd

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl unzip \
 && curl -fsSL -o /tmp/scanner.zip \
      "https://binaries.sonarsource.com/Distribution/sonar-scanner-cli/sonar-scanner-cli-${SCANNER_VERSION}-linux-x64.zip" \
 && echo "${SCANNER_SHA256}  /tmp/scanner.zip" | sha256sum -c - \
 && unzip -q /tmp/scanner.zip -d /opt \
 && mv "/opt/sonar-scanner-${SCANNER_VERSION}-linux-x64" /opt/sonar-scanner \
 && rm /tmp/scanner.zip \
 && apt-get purge -y curl unzip && apt-get autoremove -y \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --uid 1000 --no-create-home --home-dir /tmp scanner \
 && mkdir -p /opt/sonar-scanner/.sonar \
 && chown scanner:scanner /opt/sonar-scanner/.sonar

# The cache volume (runners.yaml) is mounted here and starts owned by the scanner user (uid 1000); the root file
# system is read-only at run time.
ENV PATH="/opt/sonar-scanner/bin:${PATH}" \
    SONAR_USER_HOME=/opt/sonar-scanner/.sonar \
    HOME=/tmp
USER scanner
