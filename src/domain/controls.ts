import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  {"key": "direction", "label": "拔模方向", "type": "select", "options": ["向顶口", "向模底"]},
  {"key": "tolerance", "label": "允许测量偏差", "type": "number", "unit": "mm", "min": 0, "max": 20, "step": 0.01},
  {"key": "minAngle", "label": "侧壁角目标", "type": "number", "unit": "°", "min": 0, "max": 45, "step": 0.1},
]

export const scenarios: Scenario[] = [
  {"name": "常规向顶口", "description": "向截面宽的一端拔出，以 0.04 mm 容差复核左右缘。", "values": {"direction": "向顶口", "tolerance": 0.04, "minAngle": 0.8}},
  {"name": "翻面试抽", "description": "反向朝模底试抽，记录各段单侧或双侧倒扣。", "values": {"direction": "向模底", "tolerance": 0.04, "minAngle": 0.8}},
  {"name": "高斜度交底", "description": "保留向顶口，给难拔的细纹型提高目标侧壁角。", "values": {"direction": "向顶口", "tolerance": 0.04, "minAngle": 5}},
]
