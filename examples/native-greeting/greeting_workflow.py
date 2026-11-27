"""A Temporal workflow that greets, waits for a human reply, then returns a conversation."""

from datetime import timedelta

from temporalio import activity, workflow
from temporalio.exceptions import ApplicationError

WORKFLOW_TYPE = "GreetingApproval"
TASK_QUEUE = "metis-native-greeting-demo"
GREETING = "你好"
MAX_REPLY_LENGTH = 500


@activity.defn(name="greet_in_chinese")
async def greet_in_chinese() -> str:
    return GREETING


@workflow.defn(name=WORKFLOW_TYPE)
class GreetingApproval:
    def __init__(self) -> None:
        self._stage = "starting"
        self._greeting = ""
        self._reply: str | None = None

    @workflow.query
    def status(self) -> dict[str, str]:
        return {"stage": self._stage, "greeting": self._greeting}

    @workflow.update
    def submit_reply(self, reply: str) -> None:
        self._reply = reply.strip()
        self._stage = "submitted"

    @submit_reply.validator
    def validate_reply(self, reply: str) -> None:
        if self._stage != "awaiting_reply" or self._reply is not None:
            raise ApplicationError("当前运行不再等待审批回复", type="NotWaiting")
        if not isinstance(reply, str) or not 1 <= len(reply.strip()) <= MAX_REPLY_LENGTH:
            raise ApplicationError("请输入 1 至 500 个字符的回复", type="InvalidReply")

    @workflow.run
    async def run(self) -> dict[str, str]:
        self._greeting = await workflow.execute_activity(
            greet_in_chinese, start_to_close_timeout=timedelta(seconds=10)
        )
        self._stage = "awaiting_reply"
        await workflow.wait_condition(lambda: self._reply is not None)
        await workflow.wait_condition(workflow.all_handlers_finished)
        assert self._reply is not None
        self._stage = "completed"
        return {
            "greeting": self._greeting,
            "reply": self._reply,
            "dialogue": f"流程：{self._greeting}\n审批回复：{self._reply}",
        }