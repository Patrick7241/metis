# Temporal coverage in Metis

Metis is a workflow editor and an operations console connected to one Temporal
namespace. It is not a drop-in replacement for Temporal Web UI, the CLI, or the
SDKs. Running a Temporal feature underneath Metis does not imply that Metis
exposes it as an operator action.

| Area | What is available in Metis | Use Temporal's tools for |
| --- | --- | --- |
| Workflows and Visibility | Workflows shows the connected namespace’s executions before the library of editable Metis definitions. The same run list is available in Operate, with status filters, exact ID/type search and permission-gated actions. | Arbitrary Visibility queries, time ranges and custom search attributes, shared saved views, other namespaces. Native definitions are code, not editable graphs. |
| History and diagnosis | Metis runs have step logs, inputs/outputs when recorded, retries, linked parent/child runs, and JSON export of stored detail. Admins see an exact native run's projected events, task queue, timing, parent and a bounded list of pending activities and attempts; the projection omits general payloads. | Complete event history and Temporal history JSON, codec decoding, arbitrary payloads, heartbeat and failure payload details, call stack, task failure views, or importing and replaying history locally. |
| Starting and stopping | Start Metis workflows from the builder or their configured triggers. Metis-owned runs support cancel, terminate and reset from the first workflow task. Admins can request cancel or terminate for an exact native Workflow ID and Run ID. | Starting arbitrary native workflow types, reset at an arbitrary event or for a native run, manual retry options, changing activity/execution options, and bulk actions. |
| Workflow messages | Send signals to a Metis-owned run, including the approvals queue. Admins can approve or reject the supported native `ModelLifecycle` demo from Reviews or the exact run page. The separate native greeting approval demonstrates one specific Temporal Update. | Arbitrary native Signal, Query, Update, or Signal/Update-with-Start. Native approvals need an explicit integration; other workflow waits do not become inbox items. |
| Schedules | Metis Schedule triggers and the next fire times, pause, and resume for schedules managed by Metis. | Browsing and managing external schedules, calendar rules not available in the Metis trigger, backfill, trigger-now, overlap controls and schedule deletion. |
| Workers and queues | Pollers and approximate backlog for the configured Metis task queue, not a namespace-wide health signal. | Inspecting other queues or their partitions, Worker Deployments and Versioning, task routing, full metrics and alerts. |
| Namespace, access and retention | One configured namespace; Metis roles protect actions. The on-demand Metis archive checks the latest 100 stored execution records against Temporal Visibility. | Namespace creation/configuration, retention and Temporal Archive, replication, Temporal Cloud IAM, codec and cluster settings. |

The two tools complement one another. For the local Temporal dev server, the
Web UI is normally at `http://localhost:8233`. When using a remote cluster, set
`VITE_TEMPORAL_UI_URL` before building the editor to point the console's link at
the correct Web UI. Authentication belongs to the target Web UI; Metis never
passes it a session token.

Metis's stored run detail is keyed by Workflow ID. For an individual attempt
after a Temporal Reset, use the external link beside that row's Run ID to open
its exact history in Temporal Web UI. Run Explorer stop and reset requests use
the selected Run ID rather than silently acting on the newest run.

References: [Temporal Web UI](https://docs.temporal.io/web-ui),
[Visibility](https://docs.temporal.io/visibility), and the
[WorkflowService API](https://github.com/temporalio/api/blob/master/temporal/api/workflowservice/v1/service.proto).