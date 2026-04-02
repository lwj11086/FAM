from pydantic import BaseModel
from typing import List, Optional, Union

RankValue = Optional[Union[str, int, float]]

class SchemeInput(BaseModel):
    schemeId: str
    rank: RankValue = ''
    score: RankValue = ''
    note: Optional[str] = ''

class ExpertAttribute(BaseModel):
    attributeId: str
    participate: bool = True
    attributeRank: RankValue = ''
    schemeInputs: List[SchemeInput]
    pairwiseText: Optional[str] = ''

class Expert(BaseModel):
    id: str
    name: str
    weight: Union[int, float]
    attributes: List[ExpertAttribute]

class Attribute(BaseModel):
    id: str
    name: str

class Scheme(BaseModel):
    id: str
    name: str

class FamRequest(BaseModel):
    projectName: Optional[str] = 'FAM'
    epsilon: RankValue = '0.0001'
    alpha: RankValue = '1'
    beta: RankValue = '1'
    zTolerance: RankValue = '0.00001'
    bigM: RankValue = '1'
    lambdaVector: Optional[str] = '1,1,1'
    tieThreshold: Union[int, float] = 0.03
    experts: List[Expert]
    attributes: List[Attribute]
    schemes: List[Scheme]