# **SDK Duplication Findings — Structured Review**

## **Overview**

This document consolidates identified patterns where custom implementations duplicate functionality already provided by the SDK. Each section outlines:

* Location
* Current pattern
* Problem
* SDK-native alternative
* Recommended fix

---

# **Core Findings**

## **1. Manual New-Items Extraction (History Slicing)**

### **Location**

* PortfolioAgent.ts:567-575
* agentUtils.ts:56-58

### **Current Pattern**

* Detects prefix overlap between **pre.items** and **historyItems**
* Uses **JSON.stringify** comparisons
* Slices history to isolate new items

### **Problem**

* Redundant logic
* Computationally inefficient (deep comparisons)
* Fragile to ordering or serialization differences

### **SDK-Native Equivalent**

* RunResult.output

> Contains only items generated in the current run

### **Recommended Fix**

* **Forward **result.output** from **runAgentWithDevTerminalSupport
* Replace all slicing logic with direct usage of:
  * result.output

---

## **2. String-Based Type Classification**

### **Location**

* PortfolioAgent.ts:124-134
* PortfolioAgent.ts:206-286

### **Current Pattern**

* Uses hardcoded sets:
  * TOOL_CALL_TYPES
  * TOOL_RESULT_TYPES
* Matches against **item.type** strings

### **Problem**

* Not forward-compatible
* Breaks if SDK introduces new types
* Operates on untyped **AgentInputItem**

### **SDK-Native Equivalent**

* RunItem[]** (from **result.newItems**)**
* Discriminated union with type-safe narrowing

### **Recommended Fix**

* **Forward **result.newItems
* Refactor classification logic to operate on **RunItem**
* Remove string-set matching entirely

---

## **3. Multi-Field Tool Payload Extraction**

### **Location**

* PortfolioAgent.ts:214-222

### **Current Pattern**

* Attempts multiple fields:
  * output
  * result
  * content
  * response.output

### **Problem**

* Indicates lack of type guarantees
* Increases ambiguity and maintenance cost

### **SDK-Native Equivalent**

* ToolCallOutputItem.rawItem.output

### **Recommended Fix**

* Transition logic to use **RunItem**
* Access payload directly via typed structure
* Remove fallback scanning logic

---

## **4. Agent Re-Creation Instead of Cloning**

### **Location**

* PortfolioAgent.ts:1547-1565

### **Current Pattern**

* Calls **Agent.create()** with full configuration
* Re-specifies existing agent config

### **Problem**

* Duplicates configuration
* Risk of drift between instances
* Harder to maintain

### **SDK-Native Equivalent**

* agent.clone({ ...overrides })

### **Recommended Fix**

```
private createRuntimePortfolioAgent(activeBundles: readonly PortfolioToolBundle[]): Agent {
  return this.portfolioManagerAgent.clone({
    tools: this.buildTrackedPortfolioTools(activeBundles, new ToolCallTracker()) as unknown as never,
  });
}
```

---

## **5. Post-Run Guardrail Enforcement**

### **Location**

* PortfolioAgent.ts:602-621

### **Current Pattern**

* Modifies **finalOutput** after run completion

### **Problem**

* Bypasses SDK lifecycle
* Introduces inconsistency with model outputs

### **SDK-Native Equivalent**

* outputGuardrails

### **Recommended Fix**

* Move guardrail logic into agent configuration
* Use SDK guardrail system instead of post-processing

---

# **Additional Findings**

## **6. Redundant Tool Filtering Logic — INVALIDATED**

> ⚠️ **Status: NOT A BUG — this is correct architecture**
> Verified 2026-03-29 via forensic review.

The `fallbackFilter` in `shared/utils/history.ts` is a **necessary workaround** for an SDK limitation:
- `removeAllTools` strips ALL reasoning items when ANY tool call is present in history
- `fallbackFilter` preserves reasoning items in that case
- This is NOT double-filtering — it is a targeted preservation mechanism for a specific SDK behavior

**Do NOT remove `fallbackFilter`.** Doing so would destroy reasoning continuity for all sessions that contain tool calls.

---

## **7. Assistant Message Mutation via Multi-Field Writes**

### **Location**

* shared/conversation/assistantOutput.ts:13-36

### **Current Pattern**

* Writes to multiple possible fields:
  * content
  * text
  * message.content

### **Problem**

* Uncertain data structure
* High risk of inconsistency

### **SDK-Native Equivalent**

* Typed assistant message in **RunItem**

### **Recommended Fix**

* Operate on **RunItem**
* Update using known, stable structure

---

## **8. Custom Retry Loop Around run()**

> ⚠️ **Status: UNVERIFIED — requires line-number confirmation in current source**
> The cited location (`core/runWithPolicies.ts:96-163`) has not been verified against the current codebase.
> Do NOT act on this finding until the location is confirmed.

### **Location** *(unverified)*

* core/runWithPolicies.ts:96-163

### **Current Pattern** *(unverified)*

### **Problem** *(unverified)*

### **SDK-Native Equivalent**

* maxTurns
* Built-in error handling

### **Recommended Action**

* Verify the cited location in current source before any implementation work

---

## **9. Streaming Fallback Re-Execution**

> ⚠️ **Status: UNVERIFIED — requires line-number confirmation in current source**
> The cited location (`devTerminal.ts:298-312`) has not been verified against the current codebase.
> Do NOT act on this finding until the location is confirmed.

### **Location** *(unverified)*

* devTerminal.ts:298-312

### **Current Pattern** *(unverified)*

### **Problem** *(unverified)*

### **SDK-Native Behavior**

* finalOutput** is expected after **await streamed.completed

### **Recommended Action**

* Verify the cited location in current source before any implementation work

---

# **Structural Root Cause**

Across all findings, the primary issue is:

## **Operating on** ****

## **AgentInputItem[]**

## ** instead of SDK-native types**

This leads to:

* Manual slicing
* String-based type checks
* Multi-field payload guessing
* Message shape ambiguity

## **Correct Direction**

Standardize on:

* result.output
* result.newItems
* **RunItem** discriminated unions

---

# **Highest-Leverage Fixes**

## **1. Surface SDK Outputs**

**Modify **runAgentWithDevTerminalSupport** to return:**

* output
* newItems

## **2. Migrate to Typed RunItem Flow**

Refactor:

* classifyTurnHistory
* Tool parsing
* Assistant message handling

## **3. Replace Agent Re-Creation**

* **Use **agent.clone()

## **4. Move Guardrails Into SDK**

* **Use **outputGuardrails

---

# **Summary**

## Resolution Status (as of 2026-03-29)

| Finding | Status | Resolution |
|---------|--------|-----------|
| #1 History slicing | ✅ Resolved | `SdkSessionAdapter` replaces manual slicing |
| #2 String-type classification | ✅ Resolved | `RunItem` discriminated unions, Tasks 3-4 |
| #3 Multi-field payload extraction | ✅ Resolved | `extractConnectKytePayloadFromOutput`, Task 4 |
| #4 Agent re-creation vs clone | ⚠️ Unverified | Cited line numbers not confirmed in current source |
| #5 Post-run guardrail enforcement | ⚠️ Unverified | Cited line numbers not confirmed |
| #6 Redundant tool filtering | ❌ Invalidated | `fallbackFilter` is correct architecture — SDK limitation workaround |
| #7 Assistant message mutation | ✅ Resolved | `updateLastAssistantMessage` removed, Task 5 |
| #8 Custom retry loop | ⚠️ Unverified | Cited line numbers not confirmed |
| #9 Streaming fallback re-execution | ⚠️ Unverified | Cited line numbers not confirmed |

## Key Correction

Finding #6 (the most actionable-sounding "bug") was incorrectly characterized. The `fallbackFilter` is a **necessary workaround** for an SDK design issue — `removeAllTools` strips reasoning content when any tool call is present. Removing it would break reasoning continuity.

## Direction

The structural direction remains valid: shift from `AgentInputItem[]` casts to `RunItem` discriminated unions and SDK-native types. However:

- Not all custom code is duplication — adapters and workarounds for SDK limitations are legitimate
- Findings must be verified against current source line numbers before implementation
- Incremental migration (Tasks 1-5) has been completed and is the correct approach
