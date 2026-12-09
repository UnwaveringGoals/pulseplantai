# PulsePlant AI implementation diagrams

## User flow

```mermaid
flowchart TD
  A["01 Equipment overview"] --> B["02 Live monitoring and context"]
  B --> C["03 Quality validation and AI diagnosis"]
  C -->|Normal variation| B
  C -->|Sensor or connectivity issue| Q["Targeted instrument or telemetry investigation"]
  Q --> B
  C -->|Corroborated abnormality| D["04 Symptoms, forecasts and risk window"]
  D --> E["3D suspected origin and affected equipment"]
  E --> F["05 Compare applicable interventions"]
  F --> G["Guided inspection, proposed work and verification stages"]
  G --> H["06 Recommend maintenance windows"]
  H --> I["User approves schedule"]
  I --> J["07 Reassess priorities and proposed dates"]
  J -->|Consequential schedule change| I
  J --> K["08 Record inspection findings and approved completion"]
  K --> L{"Sustained comparable recovery readings?"}
  L -->|Pending| B
  L -->|Persistent abnormalities| C
  L -->|Within expected bands| M["09 Energy impact and future prevention"]
  M --> B
  P["Presenter-only synthetic session"] --> A
```

## System architecture

```mermaid
flowchart LR
  SIM["Shared seeded Python simulator"]
  INTERNAL["Internal live collector"]
  TX["Python transmitter"]
  HOTSPOT["Personal mobile hotspot<br/>5G unverified"]
  API["FastAPI shared ingestion<br/>Bearer credential for remote data"]
  DB["SQLite<br/>equipment, telemetry, receipts,<br/>maintenance, work orders and snapshots"]
  LEARN["Healthy contextual regression<br/>and held-out band calibration"]
  ENGINE["Shared analysis engine<br/>quality, residuals, sustained patterns,<br/>dependencies, forecasts and notifications"]
  OPS["Scheduling, recovery matching,<br/>solutions and exports"]
  UI["React operator dashboard<br/>15-second polling and presenter controls"]
  SCENE["One Three.js scene<br/>selection, camera presets and fault markers"]
  OUT["CSV and JSON exports<br/>units, provenance and assumptions"]
  SIM --> INTERNAL
  SIM --> TX
  TX --> HOTSPOT --> API
  INTERNAL --> DB
  API --> DB
  DB --> LEARN --> ENGINE
  DB --> ENGINE
  ENGINE --> DB
  DB --> OPS
  ENGINE --> OPS
  OPS --> UI
  DB --> UI
  UI --> SCENE
  OPS --> OUT
```

External transmission needs a configured HTTPS endpoint and operator access controls. Actual mobile network transmission has not been verified. Scenario labels and simulated outcomes remain outside diagnostic inputs.
