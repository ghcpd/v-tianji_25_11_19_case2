const assert = require('assert');
const { DashboardEnhanced, TaskManagerEnhanced } = require('./dashboard-enhanced');

// Basic tests
(async () => {
  // Test 1: Add tasks with dependencies and auto-unlock behavior
  const tm = new TaskManagerEnhanced();
  tm.addTask({ id: 1, userId: 1, title: 'A', status: 'Todo', priority: 2, dependencies: [], subTasks: [] });
  tm.addTask({ id: 2, userId: 1, title: 'B', status: 'Todo', priority: 3, dependencies: [1], subTasks: [] });
  tm.addTask({ id: 3, userId: 1, title: 'C', status: 'Todo', priority: 4, dependencies: [2], subTasks: [] });

  // Start: cannot start 2 or 3
  assert.strictEqual(tm.canStart(tm.getTask(2)), false, 'Task 2 should not be startable');
  assert.strictEqual(tm.canStart(tm.getTask(3)), false, 'Task 3 should not be startable');

  // Mark 1 Done -> 2 auto starts because of auto-start logic when dependency done
  tm.setTaskStatus(1, 'Done');
  // After set 1 done, 2 should be InProgress because setTaskStatus auto-starts dependents
  assert.strictEqual(tm.getTask(2).status, 'InProgress', 'Task 2 should be auto-started');

  // Now set 2 Done -> 3 auto starts
  tm.setTaskStatus(2, 'Done');
  assert.strictEqual(tm.getTask(3).status, 'InProgress', 'Task 3 should be auto-started');

  // Test 2: Batch updates
  tm.addTask({ id: 10, userId: 1, title: 'X', status: 'Todo', priority: 1, dependencies: [], subTasks: [] });
  tm.addTask({ id: 11, userId: 1, title: 'Y', status: 'Todo', priority: 4, dependencies: [], subTasks: [] });
  const changed = tm.batchSetStatus([10, 11], 'Done');
  assert.strictEqual(changed, 2, 'Batch update should change two tasks');
  assert.strictEqual(tm.getTask(11).status, 'Done');

  // Test 3: getHighPriorityTasks dynamic priority
  tm.addTask({ id: 20, userId: 1, title: 'P', status: 'Todo', priority: 3, dependencies: [], subTasks: [] });
  tm.addTask({ id: 21, userId: 1, title: 'Q', status: 'Todo', priority: 2, dependencies: [20], subTasks: [] });
  // Put 20 done to influence dynamic priority when checking
  tm.setTaskStatus(20, 'Done');
  // now 21 depends on 20, but 20 done so 21 should be auto-started
  assert.strictEqual(tm.getTask(21).status, 'InProgress');

  const hp = tm.getHighPriorityTasks(3);
  // Should include tasks id 21 or others with dynamic priority >=3
  assert.ok(Array.isArray(hp), 'High priority tasks should be an array');

  // Test 4: simulateConcurrentProgress makes progress and finishes
  tm.addTask({ id: 100, userId: 1, title: 'Alpha', status: 'Todo', priority: 5, dependencies: [], subTasks: [], delay: 0 });
  tm.addTask({ id: 101, userId: 1, title: 'Beta', status: 'Todo', priority: 4, dependencies: [], subTasks: [], delay: 0 });
  await tm.simulateConcurrentProgress({ concurrency: 2, interval: 1, steps: 5 });
  assert.strictEqual(tm.getTask(100).status, 'Done', 'Task 100 should finish');
  assert.strictEqual(tm.getTask(101).status, 'Done', 'Task 101 should finish');

  // Test 5: Dashboard and reporting
  const db = new DashboardEnhanced();
  db.users.set(1, { id: 1, name: 'User1', email: 'u1@example.com', isActive: true });
  db.users.set(2, { id: 2, name: 'User2', email: 'u2@example.com', isActive: false });
  db.taskManager.addTask({ id: 200, userId: 1, title: 'T200', status: 'Done', priority: 2, dependencies: [], subTasks: [] });
  db.taskManager.addTask({ id: 201, userId: 1, title: 'T201', status: 'Todo', priority: 4, dependencies: [], subTasks: [] });
  const report = db.generateReport();
  assert.strictEqual(report.find(r => r.user === 'User1').done, 1);

  // Test 6: heavyComputation caching
  const v1 = db.heavyComputation();
  const v2 = db.heavyComputation();
  assert.strictEqual(v1, v2, 'heavyComputation should be cached and return same value');

  console.log('All tests passed ✅');
})();
