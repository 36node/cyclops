ARG BASE_IMAGE=harbor.36node.com/common/node:22-alpine3.23
FROM ${BASE_IMAGE}

ARG PYTHON_VERSION_MIN=3.12
ARG ANSIBLE_CORE_VERSION=2.20.0
ARG KUBECTL_VERSION=v1.33.0
ARG HELM_VERSION=v3.20.0
ARG TARGETARCH=amd64

WORKDIR /workspace

RUN apk add --no-cache \
    ca-certificates \
    curl \
    git \
    gzip \
    openssh-client \
    py3-pip \
    py3-virtualenv \
    "python3>=${PYTHON_VERSION_MIN}" \
    tar

ENV PATH="/opt/ansible/bin:${PATH}"

COPY python-requirements.txt requirements.yaml /tmp/
RUN python3 -c 'import os, sys; minimum = tuple(map(int, os.environ["PYTHON_VERSION_MIN"].split("."))); assert sys.version_info >= minimum, sys.version' \
  && python3 -m venv /opt/ansible \
  && pip install --no-cache-dir \
    "ansible-core==${ANSIBLE_CORE_VERSION}" \
  && pip install --no-cache-dir -r /tmp/python-requirements.txt \
  && for attempt in 1 2 3 4 5; do \
      ansible-galaxy install -r /tmp/requirements.yaml && break; \
      if [ "$attempt" -eq 5 ]; then exit 1; fi; \
      sleep 5; \
    done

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

COPY . .

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

ENTRYPOINT ["/entrypoint.sh"]
