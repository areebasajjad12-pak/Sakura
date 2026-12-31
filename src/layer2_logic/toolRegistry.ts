export interface RegisteredToolInfo {
  name: string;
  label: string;
  description: string;
  category: 'system' | 'memory' | 'vault' | 'schedule';
}

export const REGISTERED_TOOLS: RegisteredToolInfo[] = [
  {
    name: 'get_system_status',
    label: 'System Telemetry',
    description: 'Inspects CPU cores, RAM utilization, OS platform, hostname, and uptime.',
    category: 'system',
  },
  {
    name: 'remember_fact',
    label: 'Save Memory',
    description: 'Writes durable facts, preferences, or projects into SQLite hybrid memory.',
    category: 'memory',
  },
  {
    name: 'search_memories',
    label: 'Recall Brain',
    description: 'Searches local memories and indexed vault notes via BM25 + cosine vectors.',
    category: 'memory',
  },
  {
    name: 'create_reminder',
    label: 'Schedule Reminder',
    description: 'Creates a persistent native desktop notification reminder.',
    category: 'schedule',
  },
  {
    name: 'save_vault_note',
    label: 'Write Vault Note',
    description: 'Creates or updates an Obsidian-compatible Markdown note in your Vault.',
    category: 'vault',
  },
  {
    name: 'list_automations',
    label: 'List Automations',
    description: 'Reads all configured local automation rules and run statistics.',
    category: 'system',
  },
  {
    name: 'run_saved_automation',
    label: 'Run Automation',
    description: 'Runs saved desktop actions (asks for confirmation before launching scripts).',
    category: 'system',
  },
  {
    name: 'get_git_status',
    label: 'Git Status',
    description: 'Checks uncommitted changes via read-only `git status -s` in a folder.',
    category: 'system',
  },
];
