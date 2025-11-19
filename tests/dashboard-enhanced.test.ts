import assert from 'assert';
import {
  TaskManager,
  TaskInput,
  Dashboard,
  FetchResponseLike,
  FetchLike,
} from '../dashboard-enhanced';

const emptyFetch: FetchLike = async () => ({
  json: async () => ([] as unknown[]),
});

type TestCase = () => Promise<void> | void;

async function testAutoUnlocking(): Promise<void> {
  const manager = new TaskManager();
  const root: TaskInput = {
    id: 1,
    userId: 1,
    title: 'Root',
    status: 'Todo',
    priority: 2,
    dependencies: [],
    subTasks: [],
  };
  const child: TaskInput = {
    id: 2,
    userId: 1,
    title: 'Child',
    status: 'Todo',
    priority: 3,
    dependencies: [1],
    delay: 1,
    subTasks: [],
  };
  let readyTriggered = false;
  manager.on('taskReady', (event) => {
    if (event.taskId === 2) readyTriggered = true;
  });
  manager.addTask(root);
  manager.addTask(child);
  manager.setTaskStatus(1, 'Done');
  const snapshot = manager.getTask(2);
  assert.strictEqual(snapshot.status, 'InProgress', 'Child task should auto-start after parent completion');
  assert.strictEqual(readyTriggered, true, 'taskReady event should fire for unlocked task');
}

function testBatchUpdateAndValidation(): void {
  const manager = new TaskManager({ autoStartUnlocked: false });
  manager.addTask({
    id: 10,
    userId: 1,
    title: 'Parent',
    status: 'Todo',
    priority: 1,
    dependencies: [],
    subTasks: [],
  });
  manager.addTask({
    id: 11,
    userId: 1,
    title: 'Dependent',
    status: 'Todo',
    priority: 4,
    dependencies: [10],
    subTasks: [],
  });
  assert.throws(
    () => manager.batchUpdateStatus([11], 'InProgress'),
    /Cannot start task 11/,
    'Should not allow starting task when dependencies incomplete',
  );
  manager.setTaskStatus(10, 'Done');
  manager.batchUpdateStatus([11], 'InProgress');
  assert.strictEqual(manager.getTask(11).status, 'InProgress');
}

async function testPriorityScheduling(): Promise<void> {
  const manager = new TaskManager({ autoStartUnlocked: false });
  manager.addTask({
    id: 20,
    userId: 2,
    title: 'Low priority',
    status: 'Todo',
    priority: 1,
    dependencies: [],
    subTasks: [],
  });
  manager.addTask({
    id: 21,
    userId: 2,
    title: 'High priority',
    status: 'Todo',
    priority: 10,
    dependencies: [],
    subTasks: [],
  });
  manager.addTask({
    id: 22,
    userId: 2,
    title: 'Mid priority',
    status: 'Todo',
    priority: 6,
    dependencies: [],
    subTasks: [],
  });

  const doneOrder: number[] = [];
  manager.on('statusChanged', (event) => {
    if (event.snapshot.status === 'Done') doneOrder.push(event.taskId);
  });

  await manager.simulateConcurrentProgress({ concurrency: 1, interval: 0, steps: 10 });
  assert.strictEqual(doneOrder[0], 21, 'High priority task should complete first');
  assert.strictEqual(doneOrder[1], 22, 'Mid priority task should complete second');
  assert.strictEqual(doneOrder[2], 20, 'Low priority task should complete last');
}

async function testSubTaskLinking(): Promise<void> {
  const manager = new TaskManager();
  manager.addTask({
    id: 30,
    userId: 3,
    title: 'Parent Task',
    status: 'Todo',
    priority: 3,
    dependencies: [],
    subTasks: [],
  });
  manager.addSubTask(30, {
    id: 31,
    userId: 3,
    title: 'Nested Subtask',
    status: 'Todo',
    priority: 5,
    dependencies: [],
    delay: 0,
    subTasks: [],
  });
  const sub = manager.getTask(31);
  assert(sub.dependencies.includes(30), 'Subtask should register parent as dependency');
  manager.setTaskStatus(30, 'Done');
  const subAfter = manager.getTask(31);
  assert.strictEqual(subAfter.status, 'InProgress', 'Subtask should auto-start after parent done');
}

function testDashboardReportingAndComputation(): void {
  const dashboard = new Dashboard({ fetchImpl: emptyFetch });
  dashboard.setUsers([
    { id: 1, name: 'Alice', email: 'alice@example.com', isActive: true },
    { id: 2, name: 'Bob', email: 'bob@example.com', isActive: false },
  ]);
  dashboard.loadTasks([
    {
      id: 100,
      userId: 1,
      title: 'Complete docs',
      status: 'Done',
      priority: 4,
      dependencies: [],
      subTasks: [],
    },
    {
      id: 101,
      userId: 1,
      title: 'Implement feature',
      status: 'InProgress',
      priority: 5,
      dependencies: [],
      subTasks: [],
    },
    {
      id: 102,
      userId: 2,
      title: 'Backlog cleanup',
      status: 'Todo',
      priority: 2,
      dependencies: [],
      subTasks: [],
    },
  ]);

  const reports = dashboard.generateUserReports();
  const aliceReport = reports.find((r) => r.userId === 1);
  assert(aliceReport, 'Alice report should exist');
  assert.strictEqual(aliceReport?.totalTasks, 2);
  assert.strictEqual(aliceReport?.doneTasks, 1);
  assert.strictEqual(aliceReport?.inProgressTasks, 1);
  assert.strictEqual(aliceReport?.highPriorityBacklog, 1);

  const val1 = dashboard.heavyComputation(1_000);
  const val2 = dashboard.heavyComputation(1_000);
  assert.strictEqual(val1, val2, 'Heavy computation should be cached for identical limits');
  const val3 = dashboard.heavyComputation(1_200);
  assert(val3 > val2, 'Increasing limit should increase result');
}

const tests: Array<{ name: string; fn: TestCase }> = [
  { name: 'Auto unlocking and readiness events', fn: testAutoUnlocking },
  { name: 'Batch updates respect dependencies', fn: testBatchUpdateAndValidation },
  { name: 'Priority scheduling favors highest priority first', fn: testPriorityScheduling },
  { name: 'Subtask linking and auto progress', fn: testSubTaskLinking },
  { name: 'Dashboard reporting and heavy computation caching', fn: testDashboardReportingAndComputation },
];

(async () => {
  for (const test of tests) {
    try {
      await test.fn();
    } catch (error) {
      console.error(`Test failed: ${test.name}`);
      throw error;
    }
  }
  console.log('All dashboard-enhanced tests passed');
})();
