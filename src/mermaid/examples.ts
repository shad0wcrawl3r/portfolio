export const EXAMPLES: { name: string; code: string }[] = [
  {
    name: 'Flowchart',
    code: `flowchart TD
  agent[Agent] --> manager[SIEM manager]
  manager --> rule{Rule match?}
  rule -->|no| archive[(Archive)]
  rule -->|yes| alert[Alert]
  alert --> triage[Analyst triage]
  triage -->|false positive| tune[Tune the rule]
  tune --> manager
  triage -->|real| incident[Open an incident]
`,
  },
  {
    name: 'Sequence',
    code: `sequenceDiagram
  participant B as Browser
  participant A as App
  participant I as Identity provider
  B->>A: GET /dashboard
  A-->>B: 302 to login
  B->>I: Sign in
  I-->>B: Authorization code
  B->>A: Callback with code
  A->>I: Exchange code for token
  I-->>A: ID token
  A-->>B: Session cookie
`,
  },
  {
    name: 'State',
    code: `stateDiagram-v2
  [*] --> New
  New --> Investigating: assigned
  Investigating --> Contained: host isolated
  Investigating --> Closed: false positive
  Contained --> Resolved: root cause fixed
  Resolved --> Closed
  Closed --> [*]
`,
  },
  {
    name: 'Class',
    code: `classDiagram
  class Alert {
    +String id
    +int level
    +acknowledge()
  }
  class Rule {
    +int id
    +String description
    +matches(event) bool
  }
  class Agent {
    +String hostname
    +send(event)
  }
  Rule "1" --> "*" Alert : raises
  Agent "1" --> "*" Alert : reported on
`,
  },
  {
    name: 'Entity relationship',
    code: `erDiagram
  USER ||--o{ SESSION : opens
  USER ||--o{ API_KEY : owns
  SESSION ||--|{ EVENT : records
  USER {
    uuid id PK
    string email
  }
  SESSION {
    uuid id PK
    uuid user_id FK
    datetime expires_at
  }
`,
  },
  {
    name: 'Gantt',
    code: `gantt
  title SIEM rollout
  dateFormat YYYY-MM-DD
  axisFormat %b %d
  tickInterval 1week
  section Setup
    Provision servers :a1, 2027-01-04, 5d
    Deploy manager    :a2, after a1, 3d
  section Rollout
    Pilot agents      :b1, after a2, 7d
    All agents        :b2, after b1, 14d
  section Tuning
    Tune rules        :c1, after b1, 21d
`,
  },
  {
    name: 'Git graph',
    code: `gitGraph
  commit
  branch feature
  commit
  commit
  checkout main
  commit
  merge feature
  commit tag: "v1.0"
`,
  },
  {
    name: 'Pie',
    code: `pie showData
  title Alerts by source
  "Endpoints" : 46
  "Firewall" : 28
  "Cloud" : 17
  "Email" : 9
`,
  },
  {
    name: 'Mindmap',
    code: `mindmap
  root((Homelab))
    Proxmox
      VMs
      Containers
    Network
      VLANs
      WireGuard
    Services
      DNS
      Monitoring
`,
  },
];
