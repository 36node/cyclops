variable "ADMIN_TAGS" {
  default = ""
}

variable "RUNNER_TAGS" {
  default = ""
}

variable "DB_TAGS" {
  default = ""
}

variable "CLUSTER_TAGS" {
  default = ""
}

variable "CLUSTER_PLATFORMS" {
  default = "linux/amd64"
}

variable "MQTT_SUB_TAGS" {
  default = ""
}

variable "MQTT_PUB_TAGS" {
  default = ""
}

variable "AGENT_TAGS" {
  default = ""
}

variable "CLI_TAGS" {
  default = ""
}

variable "AIO_TAGS" {
  default = ""
}

variable "PLAYGROUND_TAGS" {
  default = ""
}

# 默认构建所有目标（AIO 镜像体积大，仅 release 时构建，不加入 default）
group "default" {
  targets = ["admin", "runner", "db", "cluster", "mqtt-subscriber", "mqtt-producer", "agent", "cli", "playground"]
}

target "admin" {
  context    = "."
  dockerfile = "apps/admin/Dockerfile"
  tags       = ADMIN_TAGS != "" ? split("\n", trimspace(ADMIN_TAGS)) : []
}

target "runner" {
  context    = "."
  dockerfile = "apps/runner/Dockerfile"
  tags       = RUNNER_TAGS != "" ? split("\n", trimspace(RUNNER_TAGS)) : []
}

target "db" {
  context    = "."
  dockerfile = "packages/db/Dockerfile"
  tags       = DB_TAGS != "" ? split("\n", trimspace(DB_TAGS)) : []
}

target "cluster" {
  context    = "apps/sample-app-cluster"
  dockerfile = "Dockerfile"
  platforms  = split(",", CLUSTER_PLATFORMS)
  tags       = CLUSTER_TAGS != "" ? split("\n", trimspace(CLUSTER_TAGS)) : []

  cache-from = ["type=registry,ref=harbor.36node.com/cyclops/cluster:cache"]
  cache-to   = ["type=registry,ref=harbor.36node.com/cyclops/cluster:cache,mode=max"]
}

target "mqtt-subscriber" {
  context    = "."
  dockerfile = "apps/mqtt-subscriber/Dockerfile"
  tags       = MQTT_SUB_TAGS != "" ? split("\n", trimspace(MQTT_SUB_TAGS)) : []
}

target "mqtt-producer" {
  context    = "."
  dockerfile = "apps/mqtt-producer/Dockerfile"
  tags       = MQTT_PUB_TAGS != "" ? split("\n", trimspace(MQTT_PUB_TAGS)) : []
}

target "agent" {
  context    = "."
  dockerfile = "apps/agent/Dockerfile"
  tags       = AGENT_TAGS != "" ? split("\n", trimspace(AGENT_TAGS)) : []
}

target "cli" {
  context    = "."
  dockerfile = "apps/cli/Dockerfile"
  tags       = CLI_TAGS != "" ? split("\n", trimspace(CLI_TAGS)) : []
}

target "aio" {
  context    = "."
  dockerfile = "apps/aio/Dockerfile"
  tags       = AIO_TAGS != "" ? split("\n", trimspace(AIO_TAGS)) : []
}

target "playground" {
  context    = "."
  dockerfile = "apps/playground/Dockerfile"
  tags       = PLAYGROUND_TAGS != "" ? split("\n", trimspace(PLAYGROUND_TAGS)) : []
}
