export type MessageStream = {
  id: string;
  name: string;
  latestAt: string;
};

export type Message = {
  id: string;
  source: string;
  collectedAt: string;
  data: unknown;
};

export type MessageStreamKeyField = {
  label: string;
  path: string;
  searchable?: boolean;
};

export type MessageStreamConfig = {
  id: string;
  topic: string;
  name?: string;
  keyFields?: MessageStreamKeyField[];
  summaryFields?: string[];
};
