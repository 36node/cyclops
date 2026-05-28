export type MqttMessage = {
  /** 实际收到消息的 topic */
  topic: string;
  /** 命中的订阅 pattern（含通配符，如 "cyclops/#"） */
  matchedPattern: string;
  payload: string;
  receivedAt: Date;
};

export type MqttSubscribeHandler = (
  message: MqttMessage
) => void | Promise<void>;

export type MqttPublishOptions = {
  qos?: 0 | 1 | 2;
  retain?: boolean;
};
