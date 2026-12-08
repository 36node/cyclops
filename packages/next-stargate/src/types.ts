export type Session = {
  subject: string;
  source?: string;
  permissions?: string[];
  roles?: string[];
  groups?: string[];
  ns?: string;
  type?: string;
  id: string;
  createdAt?: Date;
  updatedAt?: Date;
  createdBy?: string;
  updatedBy?: string;
};

export type SignInCredential = { login: string; password: string };
export type SignInProvider = string;
export type SignInParams = SignInCredential | SignInProvider;
export type SignInState = {
  from?: string;
  [key: string]: unknown;
};
