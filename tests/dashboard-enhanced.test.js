"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const dashboard_enhanced_1 = require("../src/dashboard-enhanced");
describe('TaskManagerEnhanced', () => {
    const makeTask = (id, deps = [], priority = 1, delay = 0, userId = 1) => ({
        id,
        userId,
        title: `Task ${id}`,
        status: 'Todo',
        priority,
        dependencies: deps,
        subTasks: [],
        delay,
    });
    test('enforces dependencies and auto-unlocks dependents', async () => {
        const tm = new dashboard_enhanced_1.TaskManagerEnhanced();
        const unlockOrder = [];
        tm.on('unlocked', (task) => unlockOrder.push(task.id));
        tm.batchAddTasks([
            makeTask(1, [], 1, 0),
            makeTask(2, [1], 2, 0),
            makeTask(3, [2], 3, 0),
        ]);
        await tm.simulateConcurrentProgress({ concurrency: 1, interval: 0, steps: 10, sleepFn: async () => { } });
        expect(tm.getPendingTasks().length).toBe(0);
        expect(unlockOrder).toEqual([2, 3]);
        expect(tm.canStart(3)).toBe(true);
    });
    test('priority scheduling picks higher priority runnable tasks', async () => {
        const tm = new dashboard_enhanced_1.TaskManagerEnhanced();
        const doneOrder = [];
        tm.on('statusChanged', (task, prev) => {
            if (task.status === 'Done')
                doneOrder.push(task.id);
        });
        tm.batchAddTasks([
            makeTask(1, [], 1, 0),
            makeTask(2, [], 5, 0),
            makeTask(3, [], 3, 0),
        ]);
        await tm.simulateConcurrentProgress({ concurrency: 1, interval: 0, steps: 5, sleepFn: async () => { } });
        expect(doneOrder[0]).toBe(2); // highest priority first
        expect(new Set(doneOrder)).toEqual(new Set([1, 2, 3]));
    });
    test('batch assign updates indices correctly', () => {
        const tm = new dashboard_enhanced_1.TaskManagerEnhanced();
        tm.batchAddTasks([
            makeTask(1, [], 1, 0, 1),
            makeTask(2, [], 1, 0, 1),
            makeTask(3, [], 1, 0, 2),
        ]);
        tm.batchAssign([
            { taskId: 1, userId: 2 },
            { taskId: 2, userId: 3 },
        ]);
        expect(tm.getTasksByUser(1).length).toBe(0);
        expect(tm.getTasksByUser(2).map(t => t.id).sort()).toEqual([1, 3]);
        expect(tm.getTasksByUser(3).map(t => t.id).sort()).toEqual([2]);
    });
    test('addSubTask wires dependencies and propagates unlocking', async () => {
        const tm = new dashboard_enhanced_1.TaskManagerEnhanced();
        const unlocks = [];
        tm.on('unlocked', t => unlocks.push(t.id));
        const parent = makeTask(1, [], 1, 0);
        tm.addTask(parent);
        tm.addSubTask(1, makeTask(10, [], 2, 0));
        await tm.simulateConcurrentProgress({ concurrency: 1, interval: 0, steps: 5, sleepFn: async () => { } });
        expect(unlocks).toContain(10);
        expect(tm.getPendingTasks().length).toBe(0);
    });
    test('detects cycles in dependency graph', () => {
        const tm = new dashboard_enhanced_1.TaskManagerEnhanced();
        tm.batchAddTasks([
            makeTask(1, [2]),
            makeTask(2, [3]),
            makeTask(3, [1]),
        ]);
        expect(() => tm.resolveDependencies()).toThrow('Cycle detected');
    });
});
describe('DashboardEnhanced', () => {
    test('heavyComputation caches results and tracks calls', () => {
        const dashboard = new dashboard_enhanced_1.DashboardEnhanced();
        const result1 = dashboard.heavyComputation('test', 1000);
        const result2 = dashboard.heavyComputation('test', 1000);
        expect(result1).toBe(result2);
        expect(dashboard.heavyComputationCalls('test')).toBe(1);
    });
    test('fetchUsers and fetchTasks use injected fetch and build report', async () => {
        const fakeUsers = [
            { id: 1, name: 'Alice', email: 'alice@example.com', isActive: true },
            { id: 2, name: 'Bob', email: 'bob@example.com', isActive: false },
        ];
        const fakeTodos = [
            { id: 1, userId: 1, title: 'Todo A' },
            { id: 2, userId: 1, title: 'Todo B' },
            { id: 3, userId: 2, title: 'Todo C' },
        ];
        const mockFetch = jest.fn(async (url) => ({
            json: async () => {
                if (url.includes('users'))
                    return fakeUsers;
                return fakeTodos;
            },
        }));
        const dashboard = new dashboard_enhanced_1.DashboardEnhanced(mockFetch);
        await dashboard.fetchUsers();
        await dashboard.fetchTasks();
        // complete one task for Alice
        dashboard.taskManager.setTaskStatus(1, 'Done');
        const report = dashboard.generateReport();
        expect(report).toContain('Alice');
        expect(report).toContain('Done 1/2');
        expect(mockFetch).toHaveBeenCalledTimes(2);
    });
});
