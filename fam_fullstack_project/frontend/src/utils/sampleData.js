const uid = () => Math.random().toString(36).slice(2, 9);

export function makeList(count, prefix) {
  return Array.from({ length: count }, (_, i) => ({ id: uid(), name: `${prefix}${i + 1}` }));
}

export function initialExperts(count, attrCount, schemeCount) {
  const attrs = makeList(attrCount, '属性');
  const schemes = makeList(schemeCount, '方案');
  return {
    experts: Array.from({ length: count }, (_, i) => ({
      id: uid(),
      name: `专家${i + 1}`,
      weight: i === 0 ? 1 : 0,
      attributes: attrs.map((a) => ({
        attributeId: a.id,
        participate: true,
        attributeRank: '',
        schemeInputs: schemes.map((s) => ({
          schemeId: s.id,
          rank: '',
          score: '',
          note: ''
        })),
        pairwiseText: ''
      }))
    })),
    attributes: attrs,
    schemes
  };
}

export function sampleData() {
  const base = initialExperts(3, 3, 4);
  base.attributes[0].name = '技术成熟度';
  base.attributes[1].name = '实施成本';
  base.attributes[2].name = '政策适配性';
  base.schemes[0].name = '方案A';
  base.schemes[1].name = '方案B';
  base.schemes[2].name = '方案C';
  base.schemes[3].name = '方案D';
  base.experts[0].weight = 0.4;
  base.experts[1].weight = 0.35;
  base.experts[2].weight = 0.25;

  const ranks = [
    { attrs: ['1', '2', '3'], schemes: [['1', '2', '3', '4'], ['2', '1', '3', '4'], ['1', '3', '2', '4']] },
    { attrs: ['2', '1', '3'], schemes: [['2', '1', '3', '4'], ['1', '2', '4', '3'], ['1', '2', '3', '4']] },
    { 
      attrs: ['1', '', '2'], 
      schemes: [['1', '3', '2', '4'], ['', '', '', ''], ['2', '1', '3', '4']],
      participate: [true, false, true]
    }
  ];

  base.experts.forEach((expert, ei) => {
    expert.attributes.forEach((ea, ai) => {
      ea.participate = ranks[ei].participate ? ranks[ei].participate[ai] : true;
      ea.attributeRank = ranks[ei].attrs[ai];
      ea.schemeInputs.forEach((si, siIdx) => {
        si.rank = ranks[ei].schemes[ai][siIdx];
      });
    });
  });

  return base;
}