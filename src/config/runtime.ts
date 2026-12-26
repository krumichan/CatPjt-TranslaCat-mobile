import Constants from "expo-constants";
import { resolveServiceAvailability } from "./service-availability";

type PublicExtras = {
  appEnvironment?: "development" | "preview" | "production";
  apiBaseUrl?: string | null;
  eas?: { projectId?: string };
  webAiScheduledDelivery?: boolean;
  curatedWriting?: boolean;
  disabledServices?: readonly string[];
};

const extras = Constants.expoConfig?.extra as PublicExtras | undefined;

export const runtime = {
  environment: extras?.appEnvironment ?? "development",
  apiBaseUrl: typeof extras?.apiBaseUrl === "string" && extras.apiBaseUrl.trim()
    ? extras.apiBaseUrl : null,
  projectId: Constants.easConfig?.projectId ?? extras?.eas?.projectId ?? null,
  webAiScheduledDelivery: extras?.webAiScheduledDelivery === true,
  curatedWriting: extras?.curatedWriting === true,
  services: resolveServiceAvailability(extras?.disabledServices, process.env.EXPO_PUBLIC_LISTENING_ENABLED === "true"),
  webBaseUrl: "https://translacat.vercel.app",
};
