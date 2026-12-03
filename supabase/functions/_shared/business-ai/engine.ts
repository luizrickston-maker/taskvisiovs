import { runAgent, type ToolCall, type ToolResult, type Turn } from './agent.ts';
import { completeProvider, type TokenUsage } from './provider.ts';
import { isCaixaRequest, isDailyPendingRequest, resolveRouting, type RoutingStore } from './routing.ts';

export type ModelTrace = Awaited<ReturnType<typeof resolveRouting>>['audit'] & TokenUsage & { call: number; status: 'running'|'completed'|'failed' };
export interface EngineDeps {
  configuration: RoutingStore;
  catalog(): Promise<Record<string,string>>;
  execute(call: ToolCall): Promise<ToolResult>;
  persistTrace(trace: ModelTrace[]): Promise<void>;
  fetcher?: typeof fetch;
}
export async function runConfiguredBusiness(userId:string,input:string,history:Turn[],deps:EngineDeps,explicitAgentId?:string) {
  const previous=history.filter(turn=>turn.role==='user').at(-1)?.content ?? '';
  const route=await resolveRouting(userId,input,previous,deps.configuration,explicitAgentId);
  const conversational=route.audit.tier==='simple';
  const resources=conversational?undefined:await deps.catalog();
  const config={...route.config,resources,conversationalOnly:conversational};
  const traces:ModelTrace[]=[];
  return runAgent(input,conversational?[]:history,{
    execute:deps.execute,
    initialCalls:[
      ...(isDailyPendingRequest(input)?[{id:'server-daily-pending',name:'business',arguments:{operation:'daily_pending'}}]:[]),
      ...(isCaixaRequest(input)?[{id:'server-caixa-summary',name:'business',arguments:{operation:'caixa_summary'}}]:[]),
    ],
    complete:async turns=>{
      const trace:ModelTrace={...route.audit,call:traces.length+1,status:'running',input_tokens:null,output_tokens:null,total_tokens:null};
      traces.push(trace);await deps.persistTrace(traces.map(item=>({...item})));
      try {
        const result=await completeProvider(config,turns,deps.fetcher,usage=>{Object.assign(trace,usage);});
        trace.status='completed';await deps.persistTrace(traces.map(item=>({...item})));
        return result;
      } catch(error) {
        trace.status='failed';await deps.persistTrace(traces.map(item=>({...item})));
        throw error;
      }
    },
  });
}
