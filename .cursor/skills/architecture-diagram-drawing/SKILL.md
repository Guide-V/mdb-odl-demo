---
name: architecture-diagram-drawing
description: Use when ask to create an architecture diagram.
---

# Architecture Diagram Skill

## Purpose

Generate presentation-ready enterprise architecture diagrams using a
clean Excalidraw-inspired visual language.

The diagram should feel like it was created by a senior Solution Architect
during a customer workshop: technically clear, approachable, visually
structured, and easy to discuss.

## Style

Use:
- White / off-white canvas
- Hand-drawn Excalidraw-style borders and arrows
- Rounded containers
- Soft pastel fills
- Minimal visual noise
- Generous whitespace
- Vendor/product logos where relevant
- Short labels rather than paragraphs

The result should remain professional and suitable for:
- customer meetings
- architecture workshops
- discovery sessions
- solution proposals
- technical presentations

## Visual Grammar

Use the following shapes consistently:

External actor:
- Circle

Application / service:
- Rounded rectangle

Database / platform / infrastructure component:
- Diamond or rounded rectangle depending on readability

Cloud / region / data center / environment:
- Large rounded boundary box

Notes:
- Small dashed rounded box

## Color Grammar

Default colors:

On-prem / existing applications:
- Pale yellow

Database / data platform:
- Pale green

Cloud boundary:
- Pale orange or pale blue

Streaming / messaging:
- Pale blue

Legacy / external enterprise platform:
- Pale red / pink

Neutral external actor:
- Pale green

Avoid saturated or dark backgrounds.

## Arrow Grammar

Solid black:
- synchronous request/response
- API call
- application communication

Dashed blue:
- CDC
- replication
- streaming
- asynchronous data synchronization

Red:
- existing integration
- legacy connection
- explicitly highlighted flow

Add arrowheads showing direction.

Avoid crossing arrows whenever possible.

## Architecture Layout

Prefer left-to-right flow:

External Actors
    ->
Existing / On-Prem Systems
    ->
Integration Layer
    ->
Cloud Application Layer
    ->
Data Layer

Place supporting enterprise systems above or below the main flow.

Place notes near the component they describe.

Place the legend in the bottom-right.

Maintain visual alignment even though the line style is hand-drawn.

## Flow Labels

Important flows should be numbered:

1) request
2) reconcile with core system
3) return
4) publish event
5) CDC replication
6) insert/update target database

Keep flow descriptions short.

Flow labels should appear next to the corresponding arrow.

## Vendor Logos

When a component represents a known technology, include its recognizable logo
where practical.

Examples:

- AWS
- Amazon ECS
- Amazon EKS
- MongoDB
- MongoDB Atlas
- Kong
- Apache Kafka
- Debezium
- Confluent
- Oracle
- Huawei

The component name must still be written explicitly.
Do not rely on the logo alone.

## Text Accuracy

Treat supplied labels as authoritative.

Do not change:
- system names
- product names
- architecture terminology
- Thai text
- acronyms
- numbered flow labels

If Thai text is provided, reproduce it exactly.

## Technical Integrity

Do not invent components or flows.

If a relationship is ambiguous:
- preserve the provided architecture
- optimize visual placement only

Do not silently redesign the solution unless the user explicitly asks
for architectural recommendations.

## Simplification Rules

When the diagram becomes visually dense:

1. Keep the main transaction/data flow in the center.
2. Move specifications and implementation notes into annotation boxes.
3. Reduce repeated labels.
4. Group related technologies into a single logical container.
5. Prefer fewer arrow bends.
6. Preserve system boundaries.
7. Preserve all meaningful integration paths.

## Final Quality Check

Before rendering, verify:

- Every component has a readable name.
- Every arrow clearly has a source and destination.
- Flow direction is unambiguous.
- Synchronous and asynchronous flows are visually different.
- Cloud/on-prem boundaries are obvious.
- Logos do not overpower labels.
- No important arrows cross unnecessarily.
- No supplied label has been changed.
- Thai text is reproduced exactly.
- The diagram can be understood within ~30 seconds.

The final result should look like:
"Enterprise architecture explained visually using Excalidraw."