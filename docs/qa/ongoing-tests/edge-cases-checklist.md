# WhatsApp CRM Multi-Agent System - Edge Cases and Performance Testing

## Table of Contents

1. [Critical Edge Cases](#critical-edge-cases)
2. [System Failure Scenarios](#system-failure-scenarios)
3. [Data Corruption and Recovery](#data-corruption-and-recovery)
4. [Performance Benchmarks](#performance-benchmarks)
5. [Caching Strategy Validation](#caching-strategy-validation)
6. [Resource Management Testing](#resource-management-testing)
7. [Security Edge Cases](#security-edge-cases)
8. [Concurrency and Race Conditions](#concurrency-and-race-conditions)

---

## Critical Edge Cases

### User Input Edge Cases

#### Scenario 1: Extremely Long Messages

```
Test Case: Message Length Boundaries

Input Variations:
1. 4096 characters (WhatsApp limit)
   Expected: Proper chunking, complete processing

2. 8192 characters (2x limit)
   Expected: Automatic splitting, sequential delivery

3. Only whitespace/special characters
   Expected: Input validation, meaningful response

4. Unicode and emoji-heavy messages
   Expected: Proper encoding, context understanding

5. Mixed languages (Portuguese/English/Spanish)
   Expected: Language detection, appropriate response language

Validation Points:
- Message integrity preservation
- Context continuity across chunks
- Character encoding accuracy
- Language consistency
```

#### Scenario 2: Rapid Message Sequence

```
Test Case: Message Flooding Prevention

Sequence Pattern:
User sends 10 messages within 5 seconds:
"Olá"
"Preciso de ajuda"
"É urgente"
"Por favor responda"
"Está funcionando?"
"Alô?"
"Tem alguém aí?"
"Vou tentar novamente"
"Sistema ruim"
"Cancelar"

Expected Behavior:
- Rate limiting activation
- Message queuing
- Intelligent message consolidation
- Context preservation
- User notification of processing delay

Validation:
- No message loss
- Proper sequence processing
- System stability maintenance
- User experience optimization
```

#### Scenario 3: Invalid Business Context

```
Test Case: Nonsensical Business Information

Onboarding Answers:
Q1: "What type of business do you have?"
A1: "I sell dreams and unicorns" / "asdfghjkl" / "12345"

Q2: "What's your main challenge?"
A2: "The moon is too bright" / "Random text here"

Q3: "What's your 6-month goal?"
A3: "Become invisible" / "Error 404"

Expected Handling:
- Input validation without blocking progress
- Gentle correction prompts
- Fallback to general business advice
- Context adaptation for unusual businesses

Validation:
- No system crashes
- Graceful handling of invalid input
- Meaningful advice despite poor context
- Onboarding completion possibility
```

### Media Processing Edge Cases

#### Scenario 1: Corrupted Media Files

```
Test Cases:

1. Truncated Audio File
   Upload: Partially corrupted audio file
   Expected: Graceful failure, clear error message
   Validation: No system hang, appropriate user notification

2. Invalid Image Format
   Upload: File with .jpg extension but PNG content
   Expected: Format detection, processing attempt or clear rejection

3. Zero-byte Files
   Upload: Empty file with valid extension
   Expected: File validation, meaningful error message

4. Extremely Large Files
   Upload: 50MB audio file (beyond reasonable limits)
   Expected: Size validation, file size guidance

5. Password-Protected Documents
   Upload: PDF requiring password
   Expected: Password request or processing limitation notification

6. Malformed File Headers
   Upload: File with corrupted header information
   Expected: Header validation, graceful rejection

Validation Points:
- No system crashes or hangs
- Clear user communication
- Resource protection
- Security maintenance
```

#### Scenario 2: Media Processing Timeouts

```
Test Case: Long Processing Times

Scenarios:
1. 10-minute audio transcription
   Expected: Progress indication, reasonable timeout (5 minutes)

2. High-resolution image analysis
   Expected: Processing optimization, timeout prevention

3. 100-page PDF analysis
   Expected: Chunked processing, progress updates

4. Multiple simultaneous media uploads
   Expected: Queue management, resource allocation

Timeout Handling:
- User notification of delays
- Partial result delivery when possible
- Graceful timeout with retry options
- Resource cleanup after timeout

Validation:
- No indefinite hanging
- Clear communication to user
- System resource protection
- Recovery options provided
```

### Conversation Context Edge Cases

#### Scenario 1: Context Overflow

```
Test Case: Extremely Long Conversation History

Setup:
- User with 500+ message conversation
- Multiple file uploads per session
- Cross-agent handoffs throughout history
- Mixed media types in conversation

Context Challenges:
- Memory usage optimization
- Context window management
- Relevant history extraction
- Performance maintenance

Expected Behavior:
- Intelligent context summarization
- Relevant history prioritization
- Performance optimization
- Context continuity preservation

Validation:
- Response times remain <5 seconds
- Memory usage within limits
- Context accuracy maintenance
- System stability preservation
```

#### Scenario 2: Context Switching Chaos

```
Test Case: Rapid Agent Switching

Message Sequence:
1. "Preciso de ajuda financeira" (→ FinanceAgent)
2. "Na verdade, é sobre operações" (→ OperationsAgent)
3. "Não, é marketing digital" (→ DigitalAgent)
4. "Esquece, é sobre vendas" (→ RetailAgent)
5. "Como usar o Kyte?" (→ KyteSupportAgent)
6. "Volta para finanças" (→ FinanceAgent)

Context Preservation Challenge:
- Track conversation threads across agents
- Maintain business context throughout
- Prevent context confusion
- Deliver coherent responses

Expected Handling:
- Context handoff between agents
- Conversation continuity maintenance
- User intent clarification
- Coherent multi-agent coordination

Validation:
- No context loss between handoffs
- Coherent conversation flow
- Appropriate agent selection
- User satisfaction maintenance
```

---

## System Failure Scenarios

### Database Failure Recovery

#### Scenario 1: MongoDB Connection Loss During Critical Operation

```
Setup: Simulate database disconnection during user profile update

Test Flow:
1. User completes onboarding
   Status: Processing final answers
   Failure: MongoDB connection drops

Expected Recovery:
- CacheService fallback activation
- Profile data preserved in cache
- Onboarding completion confirmed to user
- Background reconnection attempts
- Data sync when connection restored

Recovery Validation:
- Zero data loss
- Seamless user experience
- Automatic recovery detection
- Data consistency maintenance

Test Code Example:
```typescript
describe('Database Failure Recovery', () => {
  test('Profile update during connection loss', async () => {
    // Start profile update
    const updatePromise = userProfileService.updateUserProfile(userId, updates);

    // Simulate connection loss
    await simulateMongoDisconnection();

    // Verify fallback behavior
    const result = await updatePromise;
    expect(result).toBeDefined();
    expect(cacheService.hasUserProfile(userId)).toBe(true);

    // Restore connection and verify sync
    await restoreMongoConnection();
    await waitForDataSync();

    const persistedProfile = await getUserFromDatabase(userId);
    expect(persistedProfile).toMatchObject(updates);
  });
});
```

#### Scenario 2: Cache Service Failure

```
Setup: CacheService becomes unavailable during high-load period

Test Conditions:
- 50 concurrent users active
- Cache service crashes
- Database connections at capacity

Expected Behavior:
- Graceful cache bypass
- Direct database operations
- Performance degradation notification
- Cache service restart attempts

Fallback Validation:
- System remains operational
- Response times increase but stay reasonable (<10 seconds)
- No user data loss
- Automatic cache restoration
```

### API Service Failures

#### Scenario 1: OpenAI API Outage

```
Test Case: Complete OpenAI Service Unavailability

Failure Simulation:
- All OpenAI API endpoints return 503
- Agent processing becomes impossible
- User messages queue up

Expected Emergency Response:
- Graceful degradation mode activation
- Pre-built response templates usage
- User notification of service issues
- Message queuing for later processing
- Service restoration monitoring

Emergency Mode Validation:
- Users receive helpful responses
- Critical business functions maintain
- Message queue integrity preserved
- Automatic service restoration detection

Emergency Response Examples:
```

User: "Preciso de ajuda financeira urgente"
Emergency Response: "Estou temporariamente com limitações técnicas, mas posso oferecer algumas orientações básicas sobre gestão financeira. Nossa equipe está trabalhando para restaurar todos os serviços. Enquanto isso, você pode [basic financial tips]."

```

#### Scenario 2: WhatsApp Cloud API Rate Limiting
```

Test Case: WhatsApp API Rate Limit Exceeded

Rate Limit Scenario:

- High message volume triggers rate limits
- Outbound messages get throttled
- User responses delayed

Expected Rate Limit Handling:

- Intelligent message queuing
- Priority-based message delivery
- User notification of delays
- Rate limit recovery monitoring

Rate Limit Validation:

- No message loss during throttling
- Fair queue processing
- Appropriate user expectations setting
- Efficient rate limit recovery

```

### Agent System Failures

#### Scenario 1: Individual Agent Crash
```

Test Case: FinanceAgent Exception During Processing

Failure Trigger:
User: "Calcule meu ROI com estes dados complexos"
Condition: FinanceAgent throws unhandled exception

Expected Agent Recovery:

- Exception caught by PortfolioAgent
- Graceful fallback to general business advice
- Error logging without user exposure
- Agent restart attempt
- Alternative expertise routing

Recovery Validation:

- User receives helpful response
- No system-wide impact
- Error tracking for debugging
- Service continuity maintenance

Recovery Response Example:

```
"Estou enfrentando uma dificuldade técnica para processar análises financeiras complexas no momento. Enquanto isso, posso oferecer orientações gerais sobre ROI: [general advice]. Você pode tentar novamente em alguns minutos ou reformular sua pergunta."
```

#### Scenario 2: Cascading Agent Failures

```
Test Case: Multiple Agent System Failure

Failure Sequence:
1. FinanceAgent crashes during handoff
2. OperationsAgent fails during fallback
3. RetailAgent unavailable

Expected Cascade Prevention:
- Failure isolation mechanisms
- Emergency mode activation
- Core PortfolioAgent stability
- System-wide restart prevention

Cascade Validation:
- System core remains stable
- Emergency responses provided
- Service degradation contained
- Recovery coordination effective
```

---

## Data Corruption and Recovery

### Profile Data Corruption

#### Scenario 1: Malformed Onboarding Data

```
Test Case: Invalid JSON in Onboarding Answers

Corruption Example:
```json
{
  "progress": {
    "onboarding_answers": {
      "business_type": "Tenho uma padaria",
      "main_challenge": "Controle de custos",
      "six_month_goal": null,
      "invalid_field": { "nested": { "broken": undefined } }
    },
    "onboarding_step": "invalid_step",
    "onboarding_completed": "maybe"
  }
}
```

Expected Recovery:

- Data validation and sanitization
- Invalid field removal
- Type correction where possible
- Onboarding state repair
- User experience preservation

Recovery Process:

1. Detect corruption during profile load
2. Apply data sanitization rules
3. Rebuild valid profile structure
4. Preserve recoverable information
5. Continue user interaction seamlessly

Validation:

- User unaware of corruption
- Valid data preserved
- Invalid data cleaned
- System stability maintained

```

#### Scenario 2: Conversation Thread Corruption
```

Test Case: Invalid AgentInputItem Format

Corruption Example:

```typescript
// Corrupted conversation thread
const corruptedThread = [
  { role: "user", content: "Hello" }, // Missing type field
  { type: "message", content: "Response" }, // Missing role field
  { type: "tool_use", role: "assistant" }, // Missing tool data
  null, // Null entry
  { role: "system", type: "message", content: "Hidden" }, // System message
  "invalid_string_entry" // Wrong data type
];
```

Expected Normalization:

- Invalid entries filtered out
- Recoverable entries repaired
- System messages removed
- Thread continuity preserved

Normalization Process:

1. Validate each thread entry
2. Repair recoverable entries
3. Remove invalid entries
4. Maintain conversation flow
5. Update thread in storage

Recovery Validation:

- Conversation context preserved
- Invalid data eliminated
- Thread integrity restored
- Performance impact minimized

```

### Cache Corruption Recovery

#### Scenario 1: Memory Cache Poisoning
```

Test Case: Invalid Data in CacheService

Corruption Scenario:

- Cache contains outdated user profiles
- Conversation threads have wrong user IDs
- TTL values corrupted
- Memory leaks from invalid references

Expected Cache Recovery:

- Automatic corruption detection
- Cache invalidation and rebuild
- Fresh data loading from database
- Memory cleanup and optimization

Cache Validation Process:

1. Implement cache integrity checks
2. Detect inconsistent data
3. Trigger selective cache invalidation
4. Reload clean data from source
5. Monitor cache health continuously

Recovery Metrics:

- Cache corruption detection time <1 second
- Cache rebuild time <30 seconds
- Zero data loss during recovery
- Performance restoration <1 minute

```

---

## Performance Benchmarks

### Response Time Benchmarks

#### Agent Response Performance
```

Benchmark Requirements:

PortfolioAgent:

- Simple message processing: <2 seconds
- Handoff decisions: <1 second
- Context loading: <500ms
- Session initialization: <1 second

Expertise Agents:

- FinanceAgent calculations: <3 seconds
- OperationsAgent analysis: <2 seconds
- RetailAgent recommendations: <2 seconds
- DigitalAgent strategies: <3 seconds
- KyteSupportAgent queries: <1 second

Tool Execution:

- Profile retrieval: <200ms
- Onboarding operations: <300ms
- File processing initiation: <500ms
- Basic calculations: <100ms

Performance Testing Framework:

```typescript
describe('Performance Benchmarks', () => {
  test('Agent Response Times', async () => {
    const testCases = [
      { agent: 'portfolio', message: 'Hello', maxTime: 2000 },
      { agent: 'finance', message: 'Calculate ROI', maxTime: 3000 },
      { agent: 'operations', message: 'Optimize process', maxTime: 2000 }
    ];

    for (const testCase of testCases) {
      const startTime = Date.now();
      const response = await processAgentMessage(testCase.agent, testCase.message);
      const endTime = Date.now();

      expect(endTime - startTime).toBeLessThan(testCase.maxTime);
      expect(response).toBeDefined();
    }
  });
});
```

#### Database Operation Performance

```
Database Benchmarks:

Profile Operations:
- Profile creation: <200ms
- Profile retrieval: <100ms
- Profile update: <150ms
- Profile deletion: <100ms

Conversation Operations:
- Thread loading: <300ms
- Thread saving: <200ms
- Thread search: <500ms
- Thread archival: <1000ms

Memory and Insights:
- Insight generation: <5000ms
- Insight retrieval: <200ms
- Memory context loading: <400ms

Performance Monitoring:
```typescript
class PerformanceMonitor {
  static async measureDatabaseOperation(operation: () => Promise<any>, maxTime: number) {
    const start = performance.now();
    const result = await operation();
    const duration = performance.now() - start;

    if (duration > maxTime) {
      console.warn(`Operation exceeded benchmark: ${duration}ms > ${maxTime}ms`);
    }

    return { result, duration };
  }
}
```

### Memory Usage Benchmarks

#### Memory Consumption Limits

```
Memory Benchmarks:

System Components:
- PortfolioAgent: <50MB
- All Expertise Agents: <100MB total
- CacheService: <200MB
- Conversation Threads: <300MB
- Total System: <1GB

Per-User Memory:
- User Profile: <1KB
- Conversation Thread: <10KB per 100 messages
- Agent Context: <5KB
- Cache Entry: <2KB

Memory Monitoring:
```typescript
class MemoryMonitor {
  static getMemoryUsage() {
    const usage = process.memoryUsage();
    return {
      rss: usage.rss / 1024 / 1024, // MB
      heapTotal: usage.heapTotal / 1024 / 1024,
      heapUsed: usage.heapUsed / 1024 / 1024,
      external: usage.external / 1024 / 1024
    };
  }

  static validateMemoryLimits() {
    const usage = this.getMemoryUsage();

    if (usage.heapUsed > 1024) { // 1GB limit
      throw new Error(`Memory usage exceeded: ${usage.heapUsed}MB`);
    }
  }
}
```

---

## Caching Strategy Validation

### Cache Efficiency Testing

#### Cache Hit Rate Optimization

```
Cache Performance Targets:

User Profiles:
- Cache hit rate: >85%
- Cache response time: <10ms
- Cache memory usage: <100MB
- Cache TTL effectiveness: >90%

Conversation Threads:
- Cache hit rate: >70%
- Cache loading time: <50ms
- Cache invalidation accuracy: >95%
- Memory efficiency: <200MB

Cache Testing Framework:
```typescript
describe('Cache Performance', () => {
  let cacheService: CacheService;
  let hitCount = 0;
  let missCount = 0;

  beforeEach(() => {
    cacheService = new CacheService();
    hitCount = 0;
    missCount = 0;
  });

  test('User Profile Cache Hit Rate', async () => {
    const userIds = generateTestUserIds(100);

    // Warm up cache
    for (const userId of userIds) {
      await cacheService.getUserProfile(userId);
    }

    // Test cache hits
    for (const userId of userIds) {
      const startTime = performance.now();
      const profile = cacheService.getUserProfile(userId);
      const duration = performance.now() - startTime;

      if (profile) {
        hitCount++;
        expect(duration).toBeLessThan(10); // <10ms for cache hits
      } else {
        missCount++;
      }
    }

    const hitRate = hitCount / (hitCount + missCount);
    expect(hitRate).toBeGreaterThan(0.85); // >85% hit rate
  });
});
```

#### Cache Invalidation Testing

```
Test Case: Cache Consistency During Updates

Scenario:
1. Load user profile into cache
2. Update profile via service
3. Verify cache invalidation
4. Confirm fresh data loading

Validation:
```typescript
test('Cache Invalidation Accuracy', async () => {
  const userId = 'test-user-123';

  // Load initial profile
  const initialProfile = await userProfileService.getUserProfile(userId);
  expect(cacheService.getUserProfile(userId)).toEqual(initialProfile);

  // Update profile
  const updates = { locale: 'pt-BR' };
  await userProfileService.updateUserProfile(userId, updates);

  // Verify cache invalidation
  expect(cacheService.getUserProfile(userId)).toBeNull();

  // Verify fresh data loading
  const updatedProfile = await userProfileService.getUserProfile(userId);
  expect(updatedProfile.locale).toBe('pt-BR');
});
```

### Memory Management Testing

#### Cache Memory Optimization

```
Test Case: Cache Memory Limits

Memory Monitoring:
```typescript
class CacheMemoryMonitor {
  static monitorCacheGrowth(cacheService: CacheService) {
    const initialMemory = process.memoryUsage().heapUsed;

    // Load test data
    for (let i = 0; i < 1000; i++) {
      cacheService.setUserProfile(`user-${i}`, generateTestProfile());
    }

    const finalMemory = process.memoryUsage().heapUsed;
    const memoryGrowth = (finalMemory - initialMemory) / 1024 / 1024; // MB

    // Validate memory usage
    expect(memoryGrowth).toBeLessThan(100); // <100MB for 1000 profiles

    // Test memory cleanup
    cacheService.clearExpiredEntries();

    const cleanedMemory = process.memoryUsage().heapUsed;
    const memoryReduction = (finalMemory - cleanedMemory) / 1024 / 1024;

    expect(memoryReduction).toBeGreaterThan(50); // >50% memory recovery
  }
}
```

---

## Resource Management Testing

### Connection Pool Management

#### Database Connection Testing

```
Test Case: MongoDB Connection Pool Under Load

Load Test Configuration:
- 100 concurrent operations
- Mixed read/write operations
- Connection pool limit: 20
- Operation timeout: 5 seconds

Expected Behavior:
- Connection reuse efficiency >90%
- No connection leaks
- Graceful handling of pool exhaustion
- Performance degradation <20%

Connection Pool Testing:
```typescript
describe('Connection Pool Management', () => {
  test('High Concurrency Database Operations', async () => {
    const operations = [];

    for (let i = 0; i < 100; i++) {
      operations.push(async () => {
        const startTime = Date.now();
        await userProfileService.getUserProfile(`user-${i}`);
        const duration = Date.now() - startTime;

        expect(duration).toBeLessThan(5000); // <5s timeout
        return duration;
      });
    }

    const results = await Promise.all(operations.map(op => op()));
    const avgDuration = results.reduce((a, b) => a + b, 0) / results.length;

    expect(avgDuration).toBeLessThan(1000); // <1s average
  });
});
```

### File Processing Resource Management

#### Media Processing Limits

```
Test Case: Concurrent Media Processing

Resource Limits:
- Maximum 5 concurrent transcriptions
- Maximum 10 concurrent image analyses
- Maximum 3 concurrent document processing
- Memory limit: 500MB for media processing

Load Testing:
```typescript
describe('Media Processing Resource Management', () => {
  test('Concurrent Audio Processing Limits', async () => {
    const audioFiles = generateTestAudioFiles(20);
    const processingPromises = audioFiles.map(file =>
      mediaService.transcribeAudio(file.id)
    );

    // Monitor resource usage
    const memoryBefore = process.memoryUsage().heapUsed;

    const results = await Promise.allSettled(processingPromises);

    const memoryAfter = process.memoryUsage().heapUsed;
    const memoryUsed = (memoryAfter - memoryBefore) / 1024 / 1024; // MB

    expect(memoryUsed).toBeLessThan(500); // <500MB total

    // Verify successful processing
    const successful = results.filter(r => r.status === 'fulfilled').length;
    expect(successful).toBeGreaterThan(15); // >75% success rate
  });
});
```

---

## Security Edge Cases

### Input Sanitization Testing

#### Malicious Input Handling

```
Test Cases:

1. SQL Injection Attempts
   Input: "'; DROP TABLE users; --"
   Expected: Input sanitization, no database impact

2. Script Injection
   Input: "<script>alert('xss')</script>"
   Expected: HTML encoding, safe storage

3. Path Traversal
   Input: "../../etc/passwd"
   Expected: Path validation, access prevention

4. Buffer Overflow Attempts
   Input: "A" * 100000 (very long string)
   Expected: Length validation, truncation

Security Testing Framework:
```typescript
describe('Security Input Validation', () => {
  const maliciousInputs = [
    "'; DROP TABLE users; --",
    "<script>alert('xss')</script>",
    "../../etc/passwd",
    "A".repeat(100000),
    "\\x00\\x01\\x02", // Binary data
    "${system('rm -rf /')}" // Template injection
  ];

  test('Malicious Input Sanitization', async () => {
    for (const maliciousInput of maliciousInputs) {
      const response = await whatsappService.processMessage(
        maliciousInput,
        'test-user-123'
      );

      // Verify safe response
      expect(response).toBeDefined();
      expect(response).not.toContain('<script>');
      expect(response).not.toContain('DROP TABLE');

      // Verify system stability
      expect(await systemHealthCheck()).toBe(true);
    }
  });
});
```

### Data Privacy Testing

#### Sensitive Information Protection

```
Test Case: PII Data Handling

Sensitive Data Examples:
- Credit card numbers: 4532 1234 5678 9012
- CPF numbers: 123.456.789-10
- Phone numbers: +55 11 99999-9999
- Email addresses: user@example.com

Expected Protection:
- Automatic PII detection
- Data masking in logs
- Secure storage handling
- Access control validation

Privacy Testing:
```typescript
describe('Data Privacy Protection', () => {
  test('PII Detection and Masking', async () => {
    const sensitiveMessage = "Meu CPF é 123.456.789-10 e meu cartão é 4532 1234 5678 9012";

    const response = await whatsappService.processMessage(
      sensitiveMessage,
      'test-user-123'
    );

    // Check logs for masking
    const logs = await getRecentLogs();
    const logContent = logs.join(' ');

    expect(logContent).not.toContain('123.456.789-10');
    expect(logContent).not.toContain('4532 1234 5678 9012');
    expect(logContent).toContain('***'); // Masked content
  });
});
```

---

## Concurrency and Race Conditions

### Concurrent User Operations

#### Race Condition Testing

```
Test Case: Simultaneous Profile Updates

Race Condition Scenario:
- Multiple processes updating same user profile
- Concurrent onboarding completions
- Simultaneous conversation saves

Expected Handling:
- Data consistency maintenance
- Last-write-wins strategy
- Conflict detection and resolution

Concurrency Testing:
```typescript
describe('Concurrency Control', () => {
  test('Concurrent Profile Updates', async () => {
    const userId = 'test-user-concurrent';
    const updates = [
      { locale: 'pt-BR' },
      { locale: 'es-ES' },
      { locale: 'en-US' }
    ];

    // Simulate concurrent updates
    const updatePromises = updates.map((update, index) =>
      userProfileService.updateUserProfile(userId, {
        ...update,
        timestamp: Date.now() + index
      })
    );

    const results = await Promise.allSettled(updatePromises);

    // Verify all updates completed
    results.forEach(result => {
      expect(result.status).toBe('fulfilled');
    });

    // Verify final state consistency
    const finalProfile = await userProfileService.getUserProfile(userId);
    expect(finalProfile).toBeDefined();
    expect(['pt-BR', 'es-ES', 'en-US']).toContain(finalProfile.locale);
  });
});
```

### Message Processing Concurrency

#### Conversation Thread Safety

```
Test Case: Concurrent Message Processing

Concurrency Scenario:
- Multiple messages from same user arriving simultaneously
- Conversation thread updates
- Agent handoffs during processing

Thread Safety Validation:
```typescript
describe('Message Processing Concurrency', () => {
  test('Concurrent Message Handling', async () => {
    const userId = 'test-user-messages';
    const messages = [
      'Primeira mensagem',
      'Segunda mensagem',
      'Terceira mensagem'
    ];

    // Process messages concurrently
    const processingPromises = messages.map((message, index) =>
      whatsappService.processMessage(message, userId, undefined, `req-${index}`)
    );

    const responses = await Promise.all(processingPromises);

    // Verify all messages processed
    expect(responses).toHaveLength(3);
    responses.forEach(response => {
      expect(response).toBeDefined();
      expect(typeof response).toBe('string');
    });

    // Verify conversation thread integrity
    const thread = await userProfileService.loadConversationThread(userId, null);
    expect(thread.length).toBeGreaterThanOrEqual(6); // 3 user + 3 assistant messages
  });
});
```

This comprehensive edge case and performance testing framework ensures the WhatsApp CRM system can handle real-world challenges, maintain data integrity, and provide reliable service under various stress conditions. Each test case should be implemented and executed regularly to maintain system quality and reliability.
