# Hoonify for Magpie · 0.3.0

非官方本地供应商插件。使用 Magpie 的 Bun 宿主，无需 npm install。采用 OpenCode v1 钩子，密码提示与账号模型同步面向 Magpie，独立 OpenCode 客户端兼容性尚未验证。

## 安装与验证

1. 将 ZIP 解压到运行 Magpie 的机器上，保留整个目录。打开「插件 → 添加插件」，选择包含 package.json 的 opencode-hoonify-auth 文件夹。Magpie 就地加载，请保留目录。
2. 在 Hoonify 供应商点击登录，输入在 [Subscriptions](https://app.hoonify.ai/dashboard/subscriptions) 创建的 API Key。登录时请求模型目录验证密钥。重复登录可添加其他密钥。凭据由 Magpie 保存在其配置目录的 plugin-auth.json 中，避免分享该文件。
3. 选择同步出的模型，发送简短文本。模型名称为 `hoonify/` 加原始模型 ID。对话和工具内容发往 api.hoonify.ai，按账号计费。测试工具调用时可让 Agent 调用一个只读工具并复述结果。

命令行等效操作，在解压目录的上一级执行。最后一步会发送真实推理请求。

```sh
magpie plugin add ./opencode-hoonify-auth
magpie plugin login hoonify
magpie plugin --json
magpie provider test hoonify
```

## 插件选项

在插件选项中填写 JSON，或使用 `magpie plugin options opencode-hoonify-auth '{"topK":20}'`。保存后重新启用插件并刷新模型。初次建议使用默认配置。

```json
{
  "quantization": "auto",
  "topK": 0,
  "modelAllowlist": [],
  "modelBlocklist": [],
  "hideDeprecated": true,
  "capacityRetries": 1
}
```

- `auto` 和 `0` 分别表示省略默认量化和 top_k。模型标签优先展示量化列表的前 16 字符。按接口实际支持的名称填写量化值，适用于全部账号，客户端显式参数优先。遇到 400 先恢复默认值。
- 名单使用原始 ID，区分大小写。空白名单放行所有模型，黑名单优先。仅在列表带弃用标记时隐藏该模型。空列表时先检查名单和账号权限。
- 目录读取 context_window 和 max_output_tokens，缺省时分别采用 8192 和 4096 的保守值，输出受上下文限制。仅声明文本输入输出。模型未明确关闭工具能力时默认声明支持。登录前无静态模型。
- 仅对 HTTP 409 no_capacity 做 0–3 次退避重试，同一次插件调用复用幂等键。已开始的 SSE 流保持原样，断流不会自动重放。401 检查密钥，404 刷新模型，429/503 交由 Magpie 处理。套餐、账户余额不在本版本内。

## 测试和参考

在插件目录执行 `bun test`，测试用模拟响应，未连接真实账号。卸载时先在 Magpie 退出账号，再移除插件。

[Magpie 插件](https://usemagpie.ai/docs/zh/plugins) · [Hoonify 模型](https://www.hoonify.com/docs/api/models) · [对话](https://www.hoonify.com/docs/api/chat-completions)
