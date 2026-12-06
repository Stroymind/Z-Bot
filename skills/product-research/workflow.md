# Skill: `product-research` (v0.1.0)

## 执行步骤
1. 读取输入商品样本与来源 URL/文件，按唯一商品 ID（`product_id`）与来源去重。
2. 对缺失的价格、成本或销量字段显式标记为 `"未知"`，绝不编造销量或把估算冒充实测。
3. 使用确定性公式计算：`unit_margin = price - unit_cost - shipping - (price * fee_rate)`，`margin_rate = unit_margin / price`。
4. 生成带原始数据快照、来源时间戳与风险提示的 Markdown + JSON 报告产物，并由独立验收器 `product-research-verify` 逐项复算核对。
