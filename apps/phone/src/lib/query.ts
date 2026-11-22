import { createQueryClient } from "@slotform/query/tanstack-query";

// The TanStack Query client the generated entry wraps the app in. A write invalidates the
// reads that name its entities: the schema `slotform generate` copies from the hub says which.
export const queryClient = createQueryClient();
