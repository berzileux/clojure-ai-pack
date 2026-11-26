'use strict';

// MCP servers the "Add MCP Server" command can install. Each entry is data:
// the command the agent runs, and the settings the user is asked for. Every
// setting ends up in a local, git-ignored env file, never in a committed config.

// MCP Toolbox for Databases (googleapis/mcp-toolbox), pinned. One maintained
// tool covers PostgreSQL, MySQL and SQL Server through its prebuilt configs.
const TOOLBOX = '@toolbox-sdk/server@1.18.0';

function toolbox(prebuilt) {
  return { command: 'npx', args: ['-y', TOOLBOX, '--prebuilt', prebuilt, '--stdio'] };
}

const DB_WARNING =
  'The agent can run any SQL this database user is allowed to run. Use a read-only user, ' +
  'ideally on a replica or a development copy, never your production primary.';

function dbFields(prefix, defaultPort) {
  return [
    { key: `${prefix}_HOST`, prompt: 'Host', default: 'localhost' },
    { key: `${prefix}_PORT`, prompt: 'Port', default: String(defaultPort), pattern: /^\d{1,5}$/ },
    { key: `${prefix}_DATABASE`, prompt: 'Database name' },
    { key: `${prefix}_USER`, prompt: 'User (read-only recommended)' },
    { key: `${prefix}_PASSWORD`, prompt: 'Password', secret: true, optional: true },
  ];
}

const CATALOG = [
  {
    id: 'postgres',
    label: 'PostgreSQL',
    detail: 'MCP Toolbox for Databases: list tables, run SQL',
    launch: toolbox('postgres'),
    requires: 'npx',
    fields: dbFields('POSTGRES', 5432),
    warning: DB_WARNING,
  },
  {
    id: 'mysql',
    label: 'MySQL',
    detail: 'MCP Toolbox for Databases: list tables, run SQL',
    launch: toolbox('mysql'),
    requires: 'npx',
    fields: dbFields('MYSQL', 3306),
    warning: DB_WARNING,
  },
  {
    id: 'mssql',
    label: 'Microsoft SQL Server',
    detail: 'MCP Toolbox for Databases: list tables, run SQL',
    launch: toolbox('mssql'),
    requires: 'npx',
    fields: dbFields('MSSQL', 1433),
    warning: DB_WARNING,
  },
  {
    id: 'github',
    label: 'GitHub',
    detail: 'Official github-mcp-server: repos, issues, pull requests',
    launch: { command: 'github-mcp-server', args: ['stdio'] },
    requires: 'github-mcp-server',
    fields: [
      {
        key: 'GITHUB_PERSONAL_ACCESS_TOKEN',
        prompt: 'GitHub personal access token (fine-grained, limited to the repos you need)',
        secret: true,
      },
      {
        key: 'GITHUB_TOOLSETS',
        prompt: 'Toolsets',
        default: 'repos,issues,pull_requests',
        pattern: /^[a-z_]+(,[a-z_]+)*$/,
      },
    ],
    choice: {
      key: 'GITHUB_READ_ONLY',
      prompt: 'Access',
      options: [
        { label: 'Read-only (recommended)', value: '1' },
        { label: 'Read and write: the agent can create issues, branches and pull requests', value: null },
      ],
    },
    warning:
      'The agent acts with your token. Use a fine-grained token limited to the repositories it needs.',
  },
];

function findServer(id) {
  return CATALOG.find((s) => s.id === id) || null;
}

module.exports = { CATALOG, TOOLBOX, findServer };
