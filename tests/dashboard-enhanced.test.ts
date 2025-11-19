import assert from 'assert';
import { DashboardEnhanced, TaskManagerEnhanced, Task } from '../dashboard-enhanced';

function makeTask(id: number, userId = 1, priority = 3, deps: number[] = [], delay = 0): Task {
  return { id, userId, title: `Task ${id}`, status: 'Todo', priority, dependencies: deps.slice(), subTasks: [], delay };
}

(async () => {
  // Basic add & dependency resolution
  const tm = new TaskManagerEnhanced();
  tm.addTask(makeTask(1));
  tm.addTask(makeTask(2, 1, 3, [1]));
  assert.strictEqual(tm.getTask(1)!.status, 'Todo');
  assert.strictEqual(tm.getTask(2)!.status, 'Todo');
  // start 1
  tm.setTaskStatus(1, 'Done');
  // after 1 done, 2 should auto-start
  assert.strictEqual(tm.getTask(2)!.status, 'InProgress');

  // Batch update validation: cannot start if deps unresolved
  tm.addTask(makeTask(3, 1, 2, [4]));
  let threw = false;
  try {
    tm.batchUpdateStatuses([{ taskId: 3, status: 'InProgress' }]);
  } catch (e) {
    threw = true;
  }
  assert.strictEqual(threw, true);

  // Simulate concurrent progress with delays and priority boost
  const tm2 = new TaskManagerEnhanced();
  tm2.addTask(makeTask(10, 1, 1));
  tm2.addTask(makeTask(11, 1, 5));
  tm2.addTask(makeTask(12, 1, 2, [], 2));
  await tm2.simulateConcurrentProgress(2, 10, 5, true);
  // high priority 11 should be done
  assert.strictEqual(tm2.getTask(11)!.status, 'Done');

  // Heavy computation caching - compare values
  const db = new DashboardEnhanced();
  const v1 = db.heavyComputation(1000);
  const v2 = db.heavyComputation(1000);
  assert.strictEqual(v1, v2);

  // Reporting generation
  const db2 = new DashboardEnhanced();
  db2.taskManager.addTask(makeTask(20, 1, 4));
  db2.taskManager.addTask(makeTask(21, 2, 2));
  db2.taskManager.setTaskStatus(20, 'Done');
  const report = db2.generateReport();
  assert.strictEqual(report.summary.total, 2);
  assert.strictEqual(report.summary.done, 1);

  // Critical path test
  db2.taskManager.addTask(makeTask(30, 1));
  db2.taskManager.addSubTask(30, makeTask(31, 1, 3));
  db2.taskManager.addSubTask(31, makeTask(32, 1, 3));
  const len = db2.taskManager.getCriticalPathLength(30);
  assert.strictEqual(len, 2);

  console.log('All tests passed.');
})();
