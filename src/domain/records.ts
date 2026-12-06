import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  {"key": "z", "label": "轴向位置", "type": "number", "unit": "mm", "min": 0, "max": 500, "step": 0.1},
  {"key": "left", "label": "左缘位置", "type": "number", "unit": "mm", "min": -250, "max": 250, "step": 0.1},
  {"key": "right", "label": "右缘位置", "type": "number", "unit": "mm", "min": -250, "max": 250, "step": 0.1},
]

export const seedRecords: Item[] = [
  {"id": "MD01", "name": "模底基面", "group": "底段", "values": {"z": 0, "left": -11.0, "right": 11.0}, "note": "以分型面垂直轴作为横截面中心参考。"},
  {"id": "MD02", "name": "底角以上", "group": "底段", "values": {"z": 6, "left": -11.3, "right": 11.6}, "note": "左侧开始缓慢外扩。"},
  {"id": "MD03", "name": "凹纹起头", "group": "腰段", "values": {"z": 12, "left": -11.9, "right": 12.1}, "note": "轻拨样件时用此处辨认纹理方向。"},
  {"id": "MD04", "name": "凹纹肩口", "group": "腰段", "values": {"z": 18, "left": -12.0, "right": 12.8}, "note": "左侧只外移 0.1 mm，右侧外扩明显。"},
  {"id": "MD05", "name": "口侧过渡", "group": "口段", "values": {"z": 24, "left": -12.7, "right": 13.3}, "note": "剖面保持原图纸左右坐标口径。"},
  {"id": "MD06", "name": "顶口平面", "group": "口段", "values": {"z": 30, "left": -13.6, "right": 14.0}, "note": "顶口截面用于估算抽拔前可用开口。"},
]
