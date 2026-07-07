"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";

import type { ApplicationPlaybookAction } from "@/features/application";

type TaskIdsByAction = Partial<Record<ApplicationPlaybookAction, string>>;

type ControllerState = {
  action: ApplicationPlaybookAction;
  open: boolean;
  taskIds: TaskIdsByAction;
};

type Controller = {
  close: () => void;
  openWithAction: (action: ApplicationPlaybookAction) => void;
  openWithTask: (action: ApplicationPlaybookAction, taskId: string) => void;
  setAction: (action: ApplicationPlaybookAction) => void;
  state: ControllerState;
};

const ApplicationDeployLogsControllerContext = createContext<Controller | null>(
  null
);

export function ApplicationDeployLogsControllerProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [state, setState] = useState<ControllerState>({
    action: "deploy",
    open: false,
    taskIds: {},
  });
  const openWithTask = useCallback(
    (action: ApplicationPlaybookAction, taskId: string) => {
      setState((previous) => ({
        action,
        open: true,
        taskIds: { ...previous.taskIds, [action]: taskId },
      }));
    },
    []
  );
  const openWithAction = useCallback((action: ApplicationPlaybookAction) => {
    setState((previous) => ({ ...previous, action, open: true }));
  }, []);
  const setAction = useCallback((action: ApplicationPlaybookAction) => {
    setState((previous) => ({ ...previous, action }));
  }, []);
  const close = useCallback(() => {
    setState((previous) => ({ ...previous, open: false }));
  }, []);
  const value = useMemo<Controller>(
    () => ({ close, openWithAction, openWithTask, setAction, state }),
    [close, openWithAction, openWithTask, setAction, state]
  );

  return (
    <ApplicationDeployLogsControllerContext.Provider value={value}>
      {children}
    </ApplicationDeployLogsControllerContext.Provider>
  );
}

export function useDeployLogsController(): Controller {
  const context = useContext(ApplicationDeployLogsControllerContext);
  if (!context) {
    throw new Error(
      "useDeployLogsController must be used inside ApplicationDeployLogsControllerProvider"
    );
  }
  return context;
}

export function useOptionalDeployLogsController(): Controller | null {
  return useContext(ApplicationDeployLogsControllerContext);
}
