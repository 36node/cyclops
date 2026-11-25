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

{{- define "cyclops.redisUrl" -}}
{{- if .Values.redis.enabled -}}redis://{{ include "cyclops.name" . }}-redis:6379{{- else -}}{{ required "redis.externalUrl is required" .Values.redis.externalUrl }}{{- end -}}
{{- end -}}

{{- define "cyclops.mqttUrl" -}}
{{- if .Values.emqx.enabled -}}mqtt://{{ include "cyclops.name" . }}-emqx:1883{{- else -}}{{ required "emqx.externalUrl is required" .Values.emqx.externalUrl }}{{- end -}}
{{- end -}}
