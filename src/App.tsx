/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef } from 'react';
import { 
  Activity, 
  Server, 
  Shield, 
  Terminal, 
  Wifi, 
  AlertTriangle, 
  CheckCircle2, 
  Play, 
  Cpu,
  Clock,
  Database,
  Lock
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface Plan {
  [key: string]: any;
}

export default function App() {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'idle' | 'generating' | 'polling' | 'completed' | 'error'>('idle');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const logsEndRef = useRef<HTMLDivElement>(null);

  const addLog = (msg: string) => {
    const timestamp = new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setLogs(prev => [...prev, `[${timestamp}] ${msg}`].slice(-50));
  };

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  const handleGenerate = async () => {
    if (!query.trim()) return;

    setStatus('generating');
      setPlan(null);
      setErrorMsg('');
      setCurrentQueryId(null);
    addLog(`Initiating remediation sequence for query: "${query.substring(0, 30)}..."`);

    try {
      const res = await fetch('/api/generate-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query })
      });

      if (!res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const errData = await res.json();
          throw new Error(errData.error || errData.details || 'Failed to initiate plan generation');
        } else {
          const text = await res.text();
          // Extract a meaningful message from HTML or plain text
          const match = text.match(/<title>(.*?)<\/title>/i);
          throw new Error(match ? match[1] : `Server error (${res.status})`);
        }
      }

      const data = await res.json();

        addLog('Agent invoked successfully. Waiting for callback...');
        if (data.warning) addLog(`⚠ ${data.warning}`);
        if (data.queryId) setCurrentQueryId(data.queryId);
        setStatus('polling');
    } catch (err: any) {
      console.error(err);
      setErrorMsg(err.message);
      setStatus('error');
      addLog(`ERROR: ${err.message}`);
    }
  };

  const [serverMeta, setServerMeta] = useState<any>(null);
  const [currentQueryId, setCurrentQueryId] = useState<string | null>(null);

  useEffect(() => {
    let interval: NodeJS.Timeout;

    if (status === 'polling') {
      interval = setInterval(async () => {
        try {
          const url = currentQueryId ? `/api/latest-plan?queryId=${currentQueryId}` : '/api/latest-plan';
          const res = await fetch(url);
          
          // Check content type
          const contentType = res.headers.get("content-type");
          if (contentType && contentType.indexOf("application/json") === -1) {
            const text = await res.text();
            console.error("Received non-JSON response from /api/latest-plan:", text.substring(0, 100));
            // This usually means we hit the frontend instead of backend, or backend crashed
            throw new Error(`Server returned non-JSON response (${res.status}). Check backend logs.`);
          }

          const data = await res.json();
          if (data.meta) {
            setServerMeta(data.meta);
          }

          if (data.plan) {
            setPlan(data.plan);
            setStatus('completed');
              addLog(`Plan received. Ready for review.`);
          } else {
            // addLog('Polling for plan...'); 
            // Don't spam logs
          }
        } catch (err) {
          console.error("Polling error", err);
        }
      }, 3000);
    }

      return () => clearInterval(interval);
    }, [status, currentQueryId]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 font-sans selection:bg-emerald-500/30">
      {/* Top Bar */}
      <header className="border-b border-slate-800 bg-slate-900/50 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-emerald-500/10 rounded-lg flex items-center justify-center border border-emerald-500/20">
              <Shield className="w-6 h-6 text-emerald-500" />
            </div>
            <div>
              <h1 className="font-bold text-lg tracking-tight text-white">Cisco Meraki AI NOC</h1>
              <div className="flex items-center gap-2 text-xs text-slate-400 font-mono">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                SYSTEM ONLINE
              </div>
            </div>
          </div>
          <div className="flex items-center gap-4 text-sm font-mono text-slate-400">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4" />
              <span>US-WEST-1</span>
            </div>
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4" />
              <span>{new Date().toLocaleTimeString()}</span>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
        
        {/* Left Column: Input & Status */}
        <div className="lg:col-span-4 space-y-6">
          
          {/* Input Card */}
          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6 shadow-lg backdrop-blur-sm">
            <div className="flex items-center gap-2 mb-4 text-emerald-400 font-mono text-sm uppercase tracking-wider">
              <Terminal className="w-4 h-4" />
              <span>Incident Report</span>
            </div>
            
            <textarea
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Describe the network anomaly or outage..."
              className="w-full h-40 bg-slate-950 border border-slate-800 rounded-lg p-4 text-sm focus:outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/50 transition-all resize-none font-mono placeholder:text-slate-600"
            />

            <button
              onClick={handleGenerate}
              disabled={status === 'generating' || status === 'polling' || !query.trim()}
              className="mt-4 w-full bg-emerald-600 hover:bg-emerald-500 text-white font-medium py-3 px-4 rounded-lg flex items-center justify-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-emerald-900/20"
            >
              {status === 'generating' ? (
                <>
                  <Activity className="w-4 h-4 animate-spin" />
                  Initializing Agent...
                </>
              ) : status === 'polling' ? (
                <>
                  <Activity className="w-4 h-4 animate-spin" />
                  Generating Plan...
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  Generate Remediation Plan
                </>
              )}
            </button>
          </div>

          {/* System Logs */}
          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6 shadow-lg backdrop-blur-sm h-[400px] flex flex-col">
            <div className="flex items-center gap-2 mb-4 text-slate-400 font-mono text-sm uppercase tracking-wider">
              <Database className="w-4 h-4" />
              <span>System Logs</span>
            </div>
            <div className="flex-1 overflow-y-auto font-mono text-xs space-y-2 pr-2 scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent">
              {logs.length === 0 && (
                <div className="text-slate-600 italic">System ready. Waiting for input...</div>
              )}
              {logs.map((log, i) => (
                <div key={i} className="text-slate-300 border-l-2 border-slate-700 pl-2 py-0.5">
                  {log}
                </div>
              ))}
              <div ref={logsEndRef} />
            </div>
          </div>

        </div>

        {/* Right Column: Plan Display */}
        <div className="lg:col-span-8">
          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-1 shadow-lg backdrop-blur-sm min-h-[600px] flex flex-col relative">
            


            {/* Header */}
            <div className="p-5 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-emerald-400 font-mono text-sm uppercase tracking-wider">
                <Cpu className="w-4 h-4" />
                <span>Remediation Plan</span>
              </div>
              {status === 'completed' && (
                <span className="bg-emerald-500/10 text-emerald-400 text-xs px-2 py-1 rounded border border-emerald-500/20 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" />
                  READY
                </span>
              )}
            </div>

            {/* Content */}
            <div className="flex-1 p-6 overflow-y-auto">
              <AnimatePresence mode="wait">
                {status === 'idle' && (
                  <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="h-full flex flex-col items-center justify-center text-slate-500 space-y-4"
                  >
                    <div className="w-20 h-20 rounded-full bg-slate-800/50 flex items-center justify-center">
                      <Wifi className="w-10 h-10 opacity-50" />
                    </div>
                    <p className="text-sm font-mono">Awaiting network telemetry...</p>
                  </motion.div>
                )}

                {(status === 'generating' || status === 'polling') && (
                  <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="h-full flex flex-col items-center justify-center space-y-6"
                  >
                    <div className="relative">
                      <div className="w-24 h-24 rounded-full border-4 border-slate-800"></div>
                      <div className="absolute top-0 left-0 w-24 h-24 rounded-full border-4 border-emerald-500 border-t-transparent animate-spin"></div>
                      <div className="absolute inset-0 flex items-center justify-center">
                        <Activity className="w-8 h-8 text-emerald-500 animate-pulse" />
                      </div>
                    </div>
                    <div className="text-center space-y-2">
                      <h3 className="text-lg font-medium text-white">Analyzing Network State</h3>
                      <p className="text-sm text-slate-400 font-mono">Consulting AI Knowledge Base...</p>
                    </div>
                  </motion.div>
                )}

                {status === 'error' && (
                  <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="h-full flex flex-col items-center justify-center text-red-400 space-y-4"
                  >
                    <AlertTriangle className="w-16 h-16" />
                    <div className="text-center">
                      <h3 className="text-lg font-bold">Generation Failed</h3>
                      <p className="text-sm mt-2 max-w-md">{errorMsg}</p>
                    </div>
                  </motion.div>
                )}

                  {status === 'completed' && plan && (
                    <motion.div
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="space-y-6"
                    >
                      {plan.error ? (
                        <div className="bg-red-500/10 border border-red-500/20 p-4 rounded-lg text-red-400 text-sm">
                          <h4 className="font-bold flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> Payload Error</h4>
                          <p>{plan.error}</p>
                        </div>
                      ) : (
                        <>
                          {/* Plan Header */}
                          <div className="space-y-1">
                            <h2 className="text-xl font-bold text-white tracking-tight">{plan.plan_name}</h2>
                            <p className="text-sm text-slate-400">{plan.incident_summary}</p>
                          </div>

                          {/* Root Cause */}
                          {plan.root_cause_hypothesis && (
                            <div className="bg-amber-500/5 border border-amber-500/20 rounded-lg p-4">
                              <div className="flex items-center gap-2 text-amber-400 font-mono text-xs uppercase tracking-wider mb-2">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                Root Cause Hypothesis
                              </div>
                              <p className="text-sm text-slate-300">{plan.root_cause_hypothesis}</p>
                            </div>
                          )}

                          {/* Diagnostic Steps */}
                          {plan.diagnostic_steps?.length > 0 && (
                            <div>
                              <div className="flex items-center gap-2 text-slate-400 font-mono text-xs uppercase tracking-wider mb-3">
                                <Activity className="w-3.5 h-3.5" />
                                Diagnostic Steps
                              </div>
                              <div className="space-y-3">
                                {plan.diagnostic_steps.map((step: any, i: number) => (
                                  <div key={i} className="flex gap-3">
                                    <div className="flex-shrink-0 w-6 h-6 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-xs font-mono text-emerald-400">
                                      {step.step_number ?? i + 1}
                                    </div>
                                    <div className="flex-1 bg-slate-800/40 rounded-lg p-3 border border-slate-700/50">
                                      <p className="text-sm text-slate-200">{step.action}</p>
                                      {step.meraki_api_reference && (
                                        <code className="mt-1.5 block text-xs text-emerald-400 bg-slate-950 px-2 py-1 rounded font-mono">
                                          {step.meraki_api_reference}
                                        </code>
                                      )}
                                      {step.expected_result && (
                                        <p className="mt-1.5 text-xs text-slate-500">{step.expected_result}</p>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Remediation Steps */}
                          {plan.remediation_steps?.length > 0 && (
                            <div>
                              <div className="flex items-center gap-2 text-slate-400 font-mono text-xs uppercase tracking-wider mb-3">
                                <Shield className="w-3.5 h-3.5" />
                                Remediation Steps
                              </div>
                              <div className="space-y-3">
                                {plan.remediation_steps.map((step: any, i: number) => (
                                  <div key={i} className="flex gap-3">
                                    <div className="flex-shrink-0 w-6 h-6 rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-xs font-mono text-emerald-400">
                                      {step.step_number ?? i + 1}
                                    </div>
                                    <div className="flex-1 bg-slate-800/40 rounded-lg p-3 border border-slate-700/50">
                                      <p className="text-sm text-slate-200">{step.action}</p>
                                      {step.meraki_api_reference && (
                                        <code className="mt-1.5 block text-xs text-emerald-400 bg-slate-950 px-2 py-1 rounded font-mono">
                                          {step.meraki_api_reference}
                                        </code>
                                      )}
                                      {step.expected_result && (
                                        <p className="mt-1.5 text-xs text-slate-500">{step.expected_result}</p>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Escalation */}
                          {plan.escalation_path && (
                            <div className="bg-slate-800/40 border border-slate-700/50 rounded-lg p-4">
                              <div className="flex items-center gap-2 text-slate-400 font-mono text-xs uppercase tracking-wider mb-2">
                                <Lock className="w-3.5 h-3.5" />
                                Escalation Path
                              </div>
                              <p className="text-sm text-slate-300">{plan.escalation_path}</p>
                            </div>
                          )}

                          {/* Copy raw JSON */}
                          <div className="pt-2 flex justify-end">
                            <button
                              onClick={() => navigator.clipboard.writeText(JSON.stringify(plan, null, 2))}
                              className="bg-slate-800 hover:bg-slate-700 text-slate-400 text-xs px-3 py-1.5 rounded border border-slate-700 flex items-center gap-1.5 transition-colors"
                            >
                              <Terminal className="w-3 h-3" /> Copy JSON
                            </button>
                          </div>
                        </>
                      )}
                    </motion.div>
                  )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

