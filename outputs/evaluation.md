# PulsePlant AI held-out evaluation

This report records actual results from synthetic held-out observations.

| Method | Normal equipment-time samples | False positives | False-positive rate | Detected fault runs | Mean detection delay |
| --- | --- | --- | --- | --- | --- |
| contextual | 3105 | 0 | 0.000% | 18/18 | 9.61 h |
| fixed_threshold | 3105 | 11 | 0.354% | 18/18 | 13.44 h |

Across jointly detected runs, contextual detection occurred on average 3.83 simulated hours earlier.

The fixed-threshold comparison produced 11 false-positive equipment-time samples and contextual detection produced zero in this test set. This reduction applies only to these synthetic samples.

## Protocol

720 healthy hourly frames per asset, seed 42, preceding the test period.

Held-out seeds 101, 202, 303.

Normal scenarios healthy, hot_weather, startup_surge.

Fault scenarios pump_bearing, chiller_deterioration, loop_blockage, lift_motor, lift_door, accelerated.

## Individual fault runs

| Seed | Scenario | Method | Onset hour | Detection hour | Delay hours |
| --- | --- | --- | --- | --- | --- |
| 101 | pump_bearing | contextual | 8 | 20 | 12 |
| 101 | pump_bearing | fixed_threshold | 8 | 20 | 12 |
| 101 | chiller_deterioration | contextual | 8 | 17 | 9 |
| 101 | chiller_deterioration | fixed_threshold | 8 | 15 | 7 |
| 101 | loop_blockage | contextual | 16 | 23 | 7 |
| 101 | loop_blockage | fixed_threshold | 16 | 37 | 21 |
| 101 | lift_motor | contextual | 8 | 18 | 10 |
| 101 | lift_motor | fixed_threshold | 8 | 28 | 20 |
| 101 | lift_door | contextual | 8 | 19 | 11 |
| 101 | lift_door | fixed_threshold | 8 | 19 | 11 |
| 101 | accelerated | contextual | 24 | 32 | 8 |
| 101 | accelerated | fixed_threshold | 24 | 32 | 8 |
| 202 | pump_bearing | contextual | 8 | 20 | 12 |
| 202 | pump_bearing | fixed_threshold | 8 | 20 | 12 |
| 202 | chiller_deterioration | contextual | 8 | 18 | 10 |
| 202 | chiller_deterioration | fixed_threshold | 8 | 22 | 14 |
| 202 | loop_blockage | contextual | 16 | 23 | 7 |
| 202 | loop_blockage | fixed_threshold | 16 | 36 | 20 |
| 202 | lift_motor | contextual | 8 | 18 | 10 |
| 202 | lift_motor | fixed_threshold | 8 | 28 | 20 |
| 202 | lift_door | contextual | 8 | 19 | 11 |
| 202 | lift_door | fixed_threshold | 8 | 19 | 11 |
| 202 | accelerated | contextual | 24 | 32 | 8 |
| 202 | accelerated | fixed_threshold | 24 | 32 | 8 |
| 303 | pump_bearing | contextual | 8 | 20 | 12 |
| 303 | pump_bearing | fixed_threshold | 8 | 20 | 12 |
| 303 | chiller_deterioration | contextual | 8 | 17 | 9 |
| 303 | chiller_deterioration | fixed_threshold | 8 | 14 | 6 |
| 303 | loop_blockage | contextual | 16 | 23 | 7 |
| 303 | loop_blockage | fixed_threshold | 16 | 37 | 21 |
| 303 | lift_motor | contextual | 8 | 19 | 11 |
| 303 | lift_motor | fixed_threshold | 8 | 28 | 20 |
| 303 | lift_door | contextual | 8 | 19 | 11 |
| 303 | lift_door | fixed_threshold | 8 | 19 | 11 |
| 303 | accelerated | contextual | 24 | 32 | 8 |
| 303 | accelerated | fixed_threshold | 24 | 32 | 8 |

## Limitations

- Synthetic observations from the same simulator family as training. Field generalisation is unverified.
- Fixed thresholds use median plus directional 97th-percentile absolute residual bands times 1.4, with engineering floors.
- Both methods use identical sustained-pattern, plausibility, startup and direct-safety gates.
- False positives count equipment-time samples in known normal scenarios after three warm-up hours.
- Detection delay is relative to injected deterioration onset. Earlier-detection advantage is relative to the fixed-threshold comparator.
- No catastrophic failure date, validated failure probability or avoided downtime is established.
