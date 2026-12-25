// 竞品调研的固定对比维度（PRD 1.1 第 5 节）。
// 每个维度配一组关键词，用于从采集的网页文本里按维度抽取证据。
export const DIMENSIONS = [
  {
    key: "feature",
    label: "功能",
    pattern: /功能|能力|支持|提供|操作|生成|处理|编辑|自动化|智能|识别|分析|搜索|检索|对话|问答|表格|报告|文件|上传|导出|整合|集成/u
  },
  {
    key: "price",
    label: "价格",
    pattern: /价格|定价|免费|付费|收费|套餐|会员|订阅|额度|计费|元|月费|年费|版块|¥|￥/u
  },
  {
    key: "audience",
    label: "目标用户",
    pattern: /面向|适合|适用|用户|场景|企业|个人|团队|行业|开发者|办公|白领|中小|人群|客户/u
  },
  {
    key: "proscons",
    label: "优劣势",
    pattern: /优点|缺点|优势|劣势|不足|限制|局限|短板|领先|便捷|高效|强大|特色|卖点|缺陷/u
  },
  {
    key: "positioning",
    label: "市场定位",
    pattern: /定位|差异|竞品|生态|市场|主打|特色|区别|壁垒|平台|战略|愿景|对标/u
  }
];

// 按维度名找配置
export function dimensionByKey(key) {
  return DIMENSIONS.find((d) => d.key === key);
}
