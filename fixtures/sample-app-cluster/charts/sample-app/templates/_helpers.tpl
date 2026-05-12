{{/*
Expand the name of the chart.
*/}}
{{- define "sample_app.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
*/}}
{{- define "sample_app.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "sample_app.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "sample_app.labels" -}}
helm.sh/chart: {{ include "sample_app.chart" . }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{- define "sample_app.selectorLabels" -}}
app.kubernetes.io/name: {{ include "sample_app.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{- define "sample_app.workloadName" -}}
{{- printf "%s-%s" (include "sample_app.name" .root) .component | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "sample_app.workloadSelectorLabels" -}}
app.kubernetes.io/name: {{ include "sample_app.workloadName" . }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
{{- end }}

{{- define "sample_app.componentLabels" -}}
{{ include "sample_app.labels" . }}
app.kubernetes.io/name: {{ include "sample_app.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{- define "sample_app.workloadComponentLabels" -}}
{{ include "sample_app.labels" .root }}
app.kubernetes.io/name: {{ include "sample_app.workloadName" . }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
{{- end }}

{{- define "sample_app.image" -}}
{{- printf "%s:%s" .Values.image.repository .Values.image.tag }}
{{- end }}
