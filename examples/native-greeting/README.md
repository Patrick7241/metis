# 中文问候与审批回复

这个例子是 Temporal Python SDK 原生工作流，不需要在 Metis 里创建或导入工作流定义。
流程先输出「你好」，等待一次手填回复，然后结束并返回两行对话。

使用已安装 `temporalio==1.37.0` 的 Python 环境。在仓库根目录启动独立的 Worker：

```sh
python -B examples/native-greeting/demo.py worker
```

另开终端启动一次运行（使用新的 Workflow ID）：

```sh
python -B examples/native-greeting/demo.py start native-greeting-approval-demo
```

两个命令默认连接 `127.0.0.1:7233` 的 `default` 命名空间，也可在子命令前指定 `--address`、`--namespace`。
以管理员身份在 Metis 的 **Overview** 或 **Operate** 打开这次运行，填入「审批回复」并提交。
Workflow Update `submit_reply` 只接受一次有效回复。完成后可在详情页的「最终对话」查看该运行的输出。
回复会进入 Temporal 运行历史，请勿输入密钥或敏感内容。