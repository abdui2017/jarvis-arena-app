export type CloudModelId =
  | "auto"
  | "ultra"
  | "lightning"
  | "kilo"
  | "pollinations"
  | "deepseek"
  | "qwen"
  | "mistral";

export type CloudModelOption = {
  id: CloudModelId;
  name: string;
  description: string;
  badge?: string;
};

export const CLOUD_MODELS: CloudModelOption[] = [
  {
    id: "auto",
    name: "Jarvis Auto",
    description: "Fastest smart cloud model with automatic failover",
    badge: "Best",
  },
  {
    id: "ultra",
    name: "Nemotron 3 Ultra 550B",
    description: "Smart 550B model for coding, plans, and diagrams",
    badge: "Smart",
  },
  {
    id: "lightning",
    name: "Nemotron 3.5 Lightning",
    description: "Rapid streaming for fast back-to-back chat",
    badge: "Fast",
  },
  {
    id: "kilo",
    name: "Kilo Auto Free",
    description: "Dynamic high-quota free model router",
  },
  {
    id: "pollinations",
    name: "GPT-6 Luna",
    description: "Independent keyless stream via Pollinations",
  },
  {
    id: "deepseek",
    name: "DeepSeek V4.1 Flash",
    description: "Sharp reasoning (auto-falls over if busy)",
  },
  {
    id: "mistral",
    name: "Mistral Small 3.2",
    description: "Direct open-weight model (auto-falls over if busy)",
    badge: "Open",
  },
  {
    id: "qwen",
    name: "Qwen 3.8 27B",
    description: "Clean open-weight model (auto-falls over if busy)",
  },
];
