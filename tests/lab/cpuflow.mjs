process.env.NODE_TOOLS='/home/claude/work/package.json'; process.env.FLOW_CPU='/home/claude/work/lab/flow_cpu.so';
import { gpu, Flow, KIND, AIR } from './gpu.mjs';
const { cpuFlow } = await import('/home/claude/repo/a/tests/accuracy/cpu.mjs');
export const CpuFlow = cpuFlow(Flow, AIR, KIND);
