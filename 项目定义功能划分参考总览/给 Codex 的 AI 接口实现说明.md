# 给 Codex 的 AI 接口实现说明

请按用户提供的**参考调用模式**实现 AI 调用模块，不要自行发明接口格式，不要擅自改成别的请求风格。

## 参考调用模式

```
curl https://ark.cn-beijing.volces.com/api/v3/responses \
-H "Authorization: Bearer YOUR_API_KEY" \
-H 'Content-Type: application/json' \
-d '{
    "model": "doubao-seed-2-0-mini-260215",
    "input": [
        {
            "role": "user",
            "content": [
                {
                    "type": "input_image",
                    "image_url": "https://ark-project.tos-cn-beijing.volces.com/doc_image/ark_demo_img_1.png"
                },
                {
                    "type": "input_text",
                    "text": "你看见了什么？"
                }
            ]
        }
    ]
}'
```

## 实现要求

请做一个**单独的 AI 配置文件**，不要把 API 地址、密钥、模型名写死在源代码里。

配置文件里至少包含这三项：

```
{
  "base_url": "https://ark.cn-beijing.volces.com/api/v3",
  "api_key": "YOUR_API_KEY",
  "model": "doubao-seed-2-0-mini-260215"
}
```

调用模块必须从这个配置文件里读取：

- `base_url`
- `api_key`
- `model`

然后把请求发到：

```
{base_url}/responses
```

请求头必须参考上面的调用模式：

```
Authorization: Bearer {api_key}
Content-Type: application/json
```

请求体格式也必须参考上面的调用模式来写，核心结构是：

```
{
  "model": "从配置文件读取",
  "input": [
    {
      "role": "user",
      "content": [
        {
          "type": "input_text",
          "text": "这里放要发给模型的文本"
        }
      ]
    }
  ]
}
```

如果后面需要多模态，再按示例中的 `input_image` + `input_text` 扩展。
 当前项目主流程先以文本调用为主。

## 重要限制

不要做这些事：

- 不要把 API key 写死在代码里
- 不要把 model 写死在代码里
- 不要自己猜接口字段名
- 不要自己改成别的 API 风格
- 不要在不确定时瞎写

如果有不会的，或者火山引擎接口细节不确定，**优先参考用户给出的官方文档**：

```
https://www.volcengine.com/docs/82379/1099455?lang=zh
```

## 一句话总结

请按用户给出的火山引擎 `responses` 调用示例实现 AI 调用模块，读取独立配置文件中的 `base_url`、`api_key`、`model`，不要写死，不会的地方参考用户给的官方文档，不要猜。
