import { withErrorStatus } from "@/lib/api-error";
import { client } from "./generated/client.gen";

export function setupApiClient() {
  client.interceptors.error.use(withErrorStatus);
}
