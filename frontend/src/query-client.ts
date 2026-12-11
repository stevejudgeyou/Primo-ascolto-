// One QueryClient for the whole app; the provider in app/_layout.tsx uses this instance.
import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient();
