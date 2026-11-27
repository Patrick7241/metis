"""Run a separate Python worker or start one greeting workflow on local Temporal."""

import argparse
import asyncio
import json
import signal

from temporalio.client import Client
from temporalio.worker import Worker

from greeting_workflow import TASK_QUEUE, GreetingApproval, greet_in_chinese


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--address", default="127.0.0.1:7233")
    parser.add_argument("--namespace", default="default")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("worker")
    commands.add_parser("start").add_argument("workflow_id")
    args = parser.parse_args()

    client = await Client.connect(args.address, namespace=args.namespace)
    if args.command == "start":
        handle = await client.start_workflow(
            GreetingApproval.run, id=args.workflow_id, task_queue=TASK_QUEUE
        )
        print(json.dumps({"workflowId": handle.id, "runId": handle.first_execution_run_id}))
        return

    stop = asyncio.Event()
    for sig in (signal.SIGINT, signal.SIGTERM):
        asyncio.get_running_loop().add_signal_handler(sig, stop.set)
    async with Worker(
        client, task_queue=TASK_QUEUE, workflows=[GreetingApproval], activities=[greet_in_chinese]
    ):
        print(f"问候工作流 Worker 已启动：{TASK_QUEUE}", flush=True)
        await stop.wait()


if __name__ == "__main__":
    asyncio.run(main())