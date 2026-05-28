"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";

type ControllerState = { open: false } | { open: true; taskId: string };

type Controller = {
  close: () => void;
  openWithTask: (taskId: string) => void;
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
  const [state, setState] = useState<ControllerState>({ open: false });
  const openWithTask = useCallback((taskId: string) => {
    setState({ open: true, taskId });
  }, []);
  const close = useCallback(() => {
    setState({ open: false });
  }, []);
  const value = useMemo<Controller>(
    () => ({ close, openWithTask, state }),
    [close, openWithTask, state]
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
