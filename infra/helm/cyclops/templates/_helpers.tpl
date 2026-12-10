{{- define "cyclops.name" -}}{{ .Release.Name }}{{- end -}}

{{- define "cyclops.labels" -}}
app.kubernetes.io/name: cyclops
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}

{{- define "cyclops.selector" -}}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/component: {{ .component }}
{{- end -}}

{{- define "cyclops.tag" -}}{{ .tag | default .root.Chart.AppVersion }}{{- end -}}

{{/*
postgres / redis / emqx 是否随 chart 部署：enabled 并且没填 externalUrl。
填了 externalUrl 就用外部的，不用再把 enabled 设成 false（cyclops release --set 传的都是字符串，"false" 在模板里算真）
*/}}
{{- define "cyclops.bundled" -}}{{- if and .enabled (not .externalUrl) -}}true{{- end -}}{{- end -}}

{{/* 开关是否打开。cyclops 按键传进来的 "false" 是字符串，也当成关 */}}
{{- define "cyclops.on" -}}{{- if and . (ne (toString .) "false") -}}true{{- end -}}{{- end -}}

{{/*
agent 的资源名：release 名已经以 -agent 结尾（只装 agent 时常用的 cyclops-agent）就直接用，
否则加 -agent，和控制端在同一个 release 或同一个 namespace 时不撞名
*/}}
{{- define "cyclops.agentName" -}}
{{- if hasSuffix "-agent" .Release.Name -}}{{ .Release.Name }}{{- else -}}{{ .Release.Name }}-agent{{- end -}}
{{- end -}}

{{- define "cyclops.redisUrl" -}}
{{- if (include "cyclops.bundled" .Values.redis) -}}redis://{{ include "cyclops.name" . }}-redis:6379{{- else -}}{{ required "redis.externalUrl is required" .Values.redis.externalUrl }}{{- end -}}
{{- end -}}

{{- define "cyclops.mqttUrl" -}}
{{- if (include "cyclops.bundled" .Values.emqx) -}}mqtt://{{ include "cyclops.name" . }}-emqx:1883{{- else -}}{{ required "emqx.externalUrl is required" .Values.emqx.externalUrl }}{{- end -}}
{{- end -}}

{{/*
agent 用的入口：MQTT over WebSocket（wss://<域名>/mqtt）、换 MQTT token 的接口（agent 按约定从 broker 地址推出，ADR-0008），
启用 gateway 时还有指标和日志的写入接口（网关校验 agent 凭证）。
*/}}
{{- define "cyclops.agentPaths" -}}
{{- $name := include "cyclops.name" . -}}
- path: /mqtt
  pathType: Prefix
  backend:
    service:
      name: {{ $name }}-emqx
      port:
        name: ws
- path: /api/agent/mqtt-token
  pathType: Exact
  backend:
    service:
      name: {{ $name }}-web
      port:
        name: http
{{- if .Values.gateway.enabled }}
- path: /api/v1/write
  pathType: Exact
  backend:
    service:
      name: {{ $name }}-gateway
      port:
        name: http
- path: /loki/api/v1/push
  pathType: Exact
  backend:
    service:
      name: {{ $name }}-gateway
      port:
        name: http
{{- end }}
{{- end }}
