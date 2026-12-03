import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiAgentForm } from './AiAgentForm';
import type { AIAgent } from '@/types/ai';
const { keys }=vi.hoisted(()=>({keys:[{id:'main',provider:'openai',is_active:true,label:'OpenAI',created_at:'2026-12-03'}]}));
vi.mock('@/hooks/useAiApiKeys',()=>({useAiApiKeys:()=>({data:keys})}));
const original:AIAgent={id:'agent',user_id:'owner',name:'Operador',description:null,system_prompt:'Execute as operações solicitadas.',model_name:'google/gemini-3-flash-preview',temperature:0.7,max_tokens:4096,context_priority:null,is_default:false,is_active:true,api_key_id:'main',routing_enabled:true,model_name_simple:'openai/gpt-4.1-nano',model_name_standard:'openai/gpt-4o-mini',model_name_complex:'openai/gpt-5-mini',api_key_id_simple:null,api_key_id_standard:null,api_key_id_complex:null,created_at:'2026-12-03',updated_at:'2026-12-03'};
let submit:ReturnType<typeof vi.fn>;
beforeEach(()=>{submit=vi.fn();});
const mount=(agent=original)=>render(<AiAgentForm open onOpenChange={()=>{}} agent={agent} onSubmit={submit}/>);
describe('rotative agent configuration',()=>{
 it('OBS-02 preserves compatible tier models sharing the principal OpenAI key',()=>{
  mount();fireEvent.click(screen.getByRole('button',{name:'Salvar Alterações'}));
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({routing_enabled:true,api_key_id:'main',api_key_id_simple:null,api_key_id_standard:null,api_key_id_complex:null,model_name_simple:'openai/gpt-4.1-nano',model_name_standard:'openai/gpt-4o-mini',model_name_complex:'openai/gpt-5-mini'}));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
 });
 it('OBS-02 refuses the shutdown simple model before saving',()=>{
  mount({...original,model_name_simple:'openai/o1-preview'});fireEvent.click(screen.getByRole('button',{name:'Salvar Alterações'}));
  expect(screen.getByRole('alert')).toHaveTextContent('Simples: O modelo o1-preview foi desativado');expect(submit).not.toHaveBeenCalled();
 });
 it('OBS-02 refuses incompatible tier providers and incompatible nonrotative primary',()=>{
  const view=mount({...original,model_name_complex:'google/gemini-3.1-pro-preview'});fireEvent.click(screen.getByRole('button',{name:'Salvar Alterações'}));
  expect(screen.getByRole('alert')).toHaveTextContent('Complexo: O modelo google/gemini-3.1-pro-preview não corresponde à chave openai');expect(submit).not.toHaveBeenCalled();
  view.rerender(<AiAgentForm open onOpenChange={()=>{}} agent={{...original,routing_enabled:false}} onSubmit={submit}/>);fireEvent.click(screen.getByRole('button',{name:'Salvar Alterações'}));
  expect(screen.getByRole('alert')).toHaveTextContent('Principal: O modelo google/gemini-3-flash-preview não corresponde');expect(submit).not.toHaveBeenCalled();
 });
 it('OBS-02 offers nano and disables shutdown o1-preview while inheriting principal provider',async()=>{
  mount();const trigger=screen.getByRole('combobox',{name:'Modelo simples'});fireEvent.pointerDown(trigger,{button:0,pointerType:'mouse'});fireEvent.click(trigger);
  expect(await screen.findByRole('option',{name:'GPT-4.1 Nano'})).toBeInTheDocument();
  expect(screen.getByRole('option',{name:'o1 Preview (desativado)'})).toHaveAttribute('aria-disabled','true');
  expect(screen.queryByRole('option',{name:'Gemini 3 Flash'})).not.toBeInTheDocument();
 });
 it('OBS-02 describes token routing as rules rather than guaranteed savings',()=>{
  mount();
  expect(screen.getByText(/regras de complexidade/)).toBeInTheDocument();
  expect(screen.getByText(/O custo depende dos modelos escolhidos e dos tokens efetivamente usados/)).toBeInTheDocument();
  expect(screen.queryByText(/garant/i)).not.toBeInTheDocument();
 });
});
