import type { Page } from './api'

export const demoSteps: {title:string;hour:number;page:Page}[] = [
  {title:'Healthy equipment operation',hour:7,page:'overview'},
  {title:'Hot weather and contextual monitoring',hour:19,page:'equipment'},
  {title:'Gradual pump deterioration',hour:28,page:'equipment'},
  {title:'Early warning and supporting evidence',hour:30,page:'insights'},
  {title:'Suspected fault in 3D',hour:30,page:'diagnostics'},
  {title:'Future symptoms and risk windows',hour:30,page:'insights'},
  {title:'Explore an interactive solution',hour:30,page:'diagnostics'},
  {title:'Approve a simulated maintenance window',hour:30,page:'maintenance'},
  {title:'Accelerated deterioration and reprioritisation',hour:53,page:'maintenance'},
  {title:'Record simulated completion and verify recovery',hour:60,page:'maintenance'},
  {title:'Review recovery and sustainability',hour:70,page:'impact'},
]
