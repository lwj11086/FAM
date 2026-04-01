from pydantic import BaseModel
from typing import List, Optional

class SchemeInput(BaseModel):
    schemeId: str
    rank: Optional[str] = ''
    score: Optional[str] = ''
    note: Optional[str] = ''

class ExpertAttribute(BaseModel):
    attributeId: str
    participate: bool = True
    attributeRank: Optional[str] = ''
    schemeInputs: List[SchemeInput]
    pairwiseText: Optional[str] = ''

class Expert(BaseModel):
    id: str
    name: str
    weight: float
    attributes: List[ExpertAttribute]

class Attribute(BaseModel):
    id: str
    name: str

class Scheme(BaseModel):
    id: str
    name: str

class FamRequest(BaseModel):
    projectName: Optional[str] = 'FAM'
    epsilon: Optional[str] = '0.0001'
    alpha: Optional[str] = '1'
    beta: Optional[str] = '1'
    zTolerance: Optional[str] = '0.00001'
    bigM: Optional[str] = '1'
    lambdaVector: Optional[str] = '1,1,1'
    tieThreshold: Optional[float] = 0.03
    experts: List[Expert]
    attributes: List[Attribute]
    schemes: List[Scheme]