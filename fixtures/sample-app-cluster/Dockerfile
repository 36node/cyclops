FROM python:3.12-alpine AS builder

ARG KUBECTL_VERSION=v1.33.0
ARG HELM_VERSION=v3.20.0
ARG TARGETARCH=amd64

RUN apk add --no-cache \
    ca-certificates \
    curl \
    gzip \
    tar

RUN curl --fail --show-error --location --retry 5 --retry-delay 2 --retry-all-errors \
    "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/${TARGETARCH}/kubectl" \
    -o /usr/local/bin/kubectl \
  && chmod +x /usr/local/bin/kubectl

RUN curl --fail --show-error --location --retry 5 --retry-delay 2 --retry-all-errors \
    "https://get.helm.sh/helm-${HELM_VERSION}-linux-${TARGETARCH}.tar.gz" \
    -o /tmp/helm.tar.gz \
  && tar -zxf /tmp/helm.tar.gz -C /tmp \
  && mv "/tmp/linux-${TARGETARCH}/helm" /usr/local/bin/helm \
  && chmod +x /usr/local/bin/helm \
  && rm -rf /tmp/helm.tar.gz "/tmp/linux-${TARGETARCH}"

FROM python:3.12-alpine AS runner

ARG ANSIBLE_CORE_VERSION=2.20.0

WORKDIR /workspace

COPY --from=builder /usr/local/bin/kubectl /usr/local/bin/kubectl
COPY --from=builder /usr/local/bin/helm /usr/local/bin/helm
COPY python-requirements.txt requirements.yaml /tmp/

RUN apk add --no-cache \
    ca-certificates \
    git \
    openssh-client

RUN apk add --no-cache \
    ca-certificates \
    openssh-client \
  && apk add --no-cache --virtual .galaxy-build-deps \
    git \
  && python -m venv /opt/ansible \
  && /opt/ansible/bin/pip install --no-cache-dir --upgrade pip \
  && /opt/ansible/bin/pip install --no-cache-dir \
    "ansible-core==${ANSIBLE_CORE_VERSION}" \
  && /opt/ansible/bin/pip install --no-cache-dir -r /tmp/python-requirements.txt \
  && for attempt in 1 2 3 4 5; do \
      /opt/ansible/bin/ansible-galaxy install -r /tmp/requirements.yaml && break; \
      if [ "$attempt" -eq 5 ]; then exit 1; fi; \
      sleep 5; \
    done \
  && /usr/local/bin/helm plugin install https://github.com/databus23/helm-diff --version "${HELM_DIFF_VERSION}" \
  && apk del .galaxy-build-deps

ENV PATH="/opt/ansible/bin:${PATH}"

COPY . .

COPY docker-entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

ENTRYPOINT ["/entrypoint.sh"]
