// 此文件由 tools/codegen/generate-role.ts 自动生成
// 请勿手动修改，修改请编辑飞书角色权限表后重新生成
// 数据源: https://adventurer.feishu.cn/wiki/MncCwmUNJiecW3k0PA6chq7Mnwg

export type RoleType = {
  value: string;
  label: string;
};

export const Role = {
  ADMIN: "ADMIN",
  PRODUCT_OPERATOR: "PRODUCT_OPERATOR",
  CUSTOMER_SERVICE: "CUSTOMER_SERVICE",
} as const;

export type Role = (typeof Role)[keyof typeof Role];

export const Roles: RoleType[] = [
  { value: "ADMIN", label: "管理员" },
  { value: "PRODUCT_OPERATOR", label: "产品运营" },
  { value: "CUSTOMER_SERVICE", label: "客服" },
];

export const RoleToPermissions: Record<string, string[]> = {
  [Role.ADMIN]: [
    "usr:ls",
    "usr:detail",
    "dig:role",
    "dig:voice",
    "dig:chat:theme",
    "dig:podcast",
    "dig:album",
    "dig:song",
    "dig:prompt",
    "dig:tag",
    "dig:figurine",
    "redem:promotion:view",
    "redem:promotion:admin",
    "redem:device-gift:view",
    "redem:device-gift:admin",
    "redem:general-gift:view",
    "redem:general-gift:admin",
    "redem:figurine-card:view",
    "redem:figurine-card:admin",
    "prod:series:view",
    "prod:series:admin",
    "device:ls",
    "device:admin",
    "device:detail",
    "analy:role",
    "analy:device",
    "analy:log",
    "analy:market",
    "feekback:wishlist",
    "feedback:report",
    "feedback:subscription",
    "sys:notification",
    "sys:website",
    "sys:user",
  ],
  [Role.PRODUCT_OPERATOR]: [
    "usr:ls",
    "usr:detail",
    "dig:role",
    "dig:voice",
    "dig:chat:theme",
    "dig:podcast",
    "dig:album",
    "dig:song",
    "dig:prompt",
    "dig:tag",
    "dig:figurine",
    "redem:promotion:view",
    "redem:promotion:admin",
    "redem:device-gift:view",
    "redem:device-gift:admin",
    "redem:general-gift:view",
    "redem:general-gift:admin",
    "redem:figurine-card:view",
    "redem:figurine-card:admin",
    "prod:series:view",
    "prod:series:admin",
    "device:ls",
    "device:admin",
    "device:detail",
    "analy:role",
    "analy:device",
    "analy:log",
    "analy:market",
    "feekback:wishlist",
    "feedback:report",
    "feedback:subscription",
    "sys:notification",
    "sys:website",
  ],
  [Role.CUSTOMER_SERVICE]: [
    "usr:ls",
    "usr:detail",
    "redem:promotion:view",
    "redem:device-gift:view",
    "redem:general-gift:view",
    "redem:figurine-card:view",
    "prod:series:view",
    "device:ls",
    "device:detail",
    "feekback:wishlist",
    "feedback:report",
    "feedback:subscription",
  ],
};

export const P = {
  usr: {
    ls: "usr:ls",
    detail: "usr:detail",
  },
  dig: {
    role: "dig:role",
    voice: "dig:voice",
    chat: {
      theme: "dig:chat:theme",
    },
    podcast: "dig:podcast",
    album: "dig:album",
    song: "dig:song",
    prompt: "dig:prompt",
    tag: "dig:tag",
    figurine: "dig:figurine",
  },
  redem: {
    promotion: {
      view: "redem:promotion:view",
      admin: "redem:promotion:admin",
    },
    "device-gift": {
      view: "redem:device-gift:view",
      admin: "redem:device-gift:admin",
    },
    "general-gift": {
      view: "redem:general-gift:view",
      admin: "redem:general-gift:admin",
    },
    "figurine-card": {
      view: "redem:figurine-card:view",
      admin: "redem:figurine-card:admin",
    },
  },
  prod: {
    series: {
      view: "prod:series:view",
      admin: "prod:series:admin",
    },
  },
  device: {
    ls: "device:ls",
    admin: "device:admin",
    detail: "device:detail",
  },
  analy: {
    role: "analy:role",
    device: "analy:device",
    log: "analy:log",
    market: "analy:market",
  },
  feekback: {
    wishlist: "feekback:wishlist",
  },
  feedback: {
    report: "feedback:report",
    subscription: "feedback:subscription",
  },
  sys: {
    notification: "sys:notification",
    website: "sys:website",
    user: "sys:user",
  },
};
