import type { AgentDefinition, ProviderDefinition } from '../types/domain.ts';
import type { AgentAdapter } from './adapter.ts';

export interface ResolvedAgent {
  def: AgentDefinition;
  provider: ProviderDefinition;
  adapter: AgentAdapter;
  quotaPool: string;
}

/** Agent definitions + provider definitions + adapter instances. Configurable, pluggable. */
export class AgentRegistry {
  private agents = new Map<string, AgentDefinition>();
  private providers = new Map<string, ProviderDefinition>();
  private adapters = new Map<string, AgentAdapter>();
  private availability = new Map<string, boolean>();

  constructor(providers: Record<string, ProviderDefinition>, agents: Record<string, AgentDefinition>) {
    for (const p of Object.values(providers)) this.providers.set(p.id, p);
    for (const a of Object.values(agents)) this.agents.set(a.id, a);
  }

  registerAdapter(adapter: AgentAdapter) {
    this.adapters.set(adapter.providerId, adapter);
  }

  addProvider(p: ProviderDefinition) {
    this.providers.set(p.id, p);
  }

  addAgent(a: AgentDefinition) {
    this.agents.set(a.id, a);
  }

  setAvailable(agentId: string, available: boolean) {
    this.availability.set(agentId, available);
  }

  isAvailable(agentId: string): boolean {
    return this.availability.get(agentId) ?? true;
  }

  has(agentId: string) {
    return this.agents.has(agentId);
  }

  agent(agentId: string): AgentDefinition {
    const a = this.agents.get(agentId);
    if (!a) throw new Error(`Unknown agent ${agentId}`);
    return a;
  }

  provider(providerId: string): ProviderDefinition {
    const p = this.providers.get(providerId);
    if (!p) throw new Error(`Unknown provider ${providerId}`);
    return p;
  }

  adapter(providerId: string): AgentAdapter | undefined {
    return this.adapters.get(providerId);
  }

  resolve(agentId: string): ResolvedAgent {
    const def = this.agent(agentId);
    const provider = this.provider(def.provider);
    const adapter = this.adapters.get(def.provider);
    if (!adapter) throw new Error(`No adapter registered for provider ${def.provider}`);
    return { def, provider, adapter, quotaPool: def.quotaPool ?? provider.quotaPool };
  }

  listAgents(): AgentDefinition[] {
    return [...this.agents.values()];
  }

  listProviders(): ProviderDefinition[] {
    return [...this.providers.values()];
  }
}
