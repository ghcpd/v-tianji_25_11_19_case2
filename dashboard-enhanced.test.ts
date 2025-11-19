import { TaskManager, Dashboard, Task, TaskStatus, User } from './dashboard-enhanced';

// ============================================================================
// TASK MANAGER TESTS
// ============================================================================

describe('TaskManager', () => {
  let taskManager: TaskManager;

  beforeEach(() => {
    taskManager = new TaskManager();
  });

  describe('Basic Task Operations', () => {
    test('should add a task successfully', () => {
      const task: Task = {
        id: 1,
        userId: 1,
        title: 'Test Task',
        status: 'Todo',
        priority: 3,
        dependencies: [],
        subTasks: []
      };

      taskManager.addTask(task);
      const retrieved = taskManager.getTask(1);
      
      expect(retrieved).toBeDefined();
      expect(retrieved?.id).toBe(1);
      expect(retrieved?.title).toBe('Test Task');
      expect(retrieved?.createdAt).toBeDefined();
    });

    test('should not add duplicate tasks', () => {
      const task: Task = {
        id: 1,
        userId: 1,
        title: 'Test Task',
        status: 'Todo',
        priority: 3,
        dependencies: [],
        subTasks: []
      };

      taskManager.addTask(task);
      taskManager.addTask(task);
      
      const allTasks = taskManager.getAllTasks();
      expect(allTasks.length).toBe(1);
    });

    test('should add tasks in batch', () => {
      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Todo', priority: 1, dependencies: [], subTasks: [] },
        { id: 2, userId: 1, title: 'Task 2', status: 'Todo', priority: 2, dependencies: [], subTasks: [] },
        { id: 3, userId: 1, title: 'Task 3', status: 'Todo', priority: 3, dependencies: [], subTasks: [] }
      ];

      taskManager.addTasksBatch(tasks);
      const allTasks = taskManager.getAllTasks();
      
      expect(allTasks.length).toBe(3);
    });
  });

  describe('Task Status Management', () => {
    test('should change task status from Todo to InProgress', () => {
      const task: Task = {
        id: 1,
        userId: 1,
        title: 'Test Task',
        status: 'Todo',
        priority: 3,
        dependencies: [],
        subTasks: []
      };

      taskManager.addTask(task);
      const result = taskManager.setTaskStatus(1, 'InProgress');
      
      expect(result).toBe(true);
      expect(taskManager.getTask(1)?.status).toBe('InProgress');
    });

    test('should change task status from InProgress to Done', () => {
      const task: Task = {
        id: 1,
        userId: 1,
        title: 'Test Task',
        status: 'Todo',
        priority: 3,
        dependencies: [],
        subTasks: []
      };

      taskManager.addTask(task);
      taskManager.setTaskStatus(1, 'InProgress');
      const result = taskManager.setTaskStatus(1, 'Done');
      
      expect(result).toBe(true);
      expect(taskManager.getTask(1)?.status).toBe('Done');
      expect(taskManager.getTask(1)?.completedAt).toBeDefined();
    });

    test('should not allow direct transition from Todo to Done', () => {
      const task: Task = {
        id: 1,
        userId: 1,
        title: 'Test Task',
        status: 'Todo',
        priority: 3,
        dependencies: [],
        subTasks: []
      };

      taskManager.addTask(task);
      const result = taskManager.setTaskStatus(1, 'Done');
      
      expect(result).toBe(false);
      expect(taskManager.getTask(1)?.status).toBe('Todo');
    });

    test('should update task statuses in batch', () => {
      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Todo', priority: 1, dependencies: [], subTasks: [] },
        { id: 2, userId: 1, title: 'Task 2', status: 'Todo', priority: 2, dependencies: [], subTasks: [] }
      ];

      taskManager.addTasksBatch(tasks);
      
      const result = taskManager.setTaskStatusBatch([
        { taskId: 1, status: 'InProgress' },
        { taskId: 2, status: 'InProgress' }
      ]);
      
      expect(result.success).toBe(2);
      expect(result.failed).toBe(0);
    });
  });

  describe('Dependencies and Workflow', () => {
    test('should not allow task to start if dependencies are not done', () => {
      const task1: Task = {
        id: 1,
        userId: 1,
        title: 'Task 1',
        status: 'Todo',
        priority: 1,
        dependencies: [],
        subTasks: []
      };

      const task2: Task = {
        id: 2,
        userId: 1,
        title: 'Task 2',
        status: 'Todo',
        priority: 2,
        dependencies: [1],
        subTasks: []
      };

      taskManager.addTask(task1);
      taskManager.addTask(task2);
      
      const result = taskManager.setTaskStatus(2, 'InProgress');
      expect(result).toBe(false);
      expect(taskManager.getTask(2)?.status).toBe('Todo');
    });

    test('should allow task to start when dependencies are done', () => {
      const task1: Task = {
        id: 1,
        userId: 1,
        title: 'Task 1',
        status: 'Todo',
        priority: 1,
        dependencies: [],
        subTasks: []
      };

      const task2: Task = {
        id: 2,
        userId: 1,
        title: 'Task 2',
        status: 'Todo',
        priority: 2,
        dependencies: [1],
        subTasks: []
      };

      taskManager.addTask(task1);
      taskManager.addTask(task2);
      
      taskManager.setTaskStatus(1, 'InProgress');
      taskManager.setTaskStatus(1, 'Done');
      
      const result = taskManager.setTaskStatus(2, 'InProgress');
      expect(result).toBe(true);
      expect(taskManager.getTask(2)?.status).toBe('InProgress');
    });

    test('should get ready tasks (tasks with all dependencies done)', () => {
      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Done', priority: 1, dependencies: [], subTasks: [] },
        { id: 2, userId: 1, title: 'Task 2', status: 'Todo', priority: 2, dependencies: [1], subTasks: [] },
        { id: 3, userId: 1, title: 'Task 3', status: 'Todo', priority: 3, dependencies: [5], subTasks: [] }
      ];

      taskManager.addTasksBatch(tasks);
      const readyTasks = taskManager.getReadyTasks();
      
      expect(readyTasks.length).toBe(1);
      expect(readyTasks[0].id).toBe(2);
    });

    test('should add subtask with automatic dependency', () => {
      const parent: Task = {
        id: 1,
        userId: 1,
        title: 'Parent Task',
        status: 'Todo',
        priority: 1,
        dependencies: [],
        subTasks: []
      };

      const child: Task = {
        id: 2,
        userId: 1,
        title: 'Child Task',
        status: 'Todo',
        priority: 2,
        dependencies: [],
        subTasks: []
      };

      taskManager.addTask(parent);
      const result = taskManager.addSubTask(1, child);
      
      expect(result).toBe(true);
      expect(taskManager.getTask(1)?.subTasks.length).toBe(1);
      expect(taskManager.getTask(2)?.dependencies).toContain(1);
    });
  });

  describe('Topological Sort and Dependencies', () => {
    test('should return topological order for tasks', () => {
      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Todo', priority: 1, dependencies: [], subTasks: [] },
        { id: 2, userId: 1, title: 'Task 2', status: 'Todo', priority: 2, dependencies: [1], subTasks: [] },
        { id: 3, userId: 1, title: 'Task 3', status: 'Todo', priority: 3, dependencies: [1], subTasks: [] },
        { id: 4, userId: 1, title: 'Task 4', status: 'Todo', priority: 4, dependencies: [2, 3], subTasks: [] }
      ];

      taskManager.addTasksBatch(tasks);
      const order = taskManager.getTopologicalOrder();
      
      expect(order.length).toBe(4);
      expect(order[0]).toBe(1); // Task 1 should be first
      expect(order[order.length - 1]).toBe(4); // Task 4 should be last
    });

    test('should detect no circular dependencies in valid graph', () => {
      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Todo', priority: 1, dependencies: [], subTasks: [] },
        { id: 2, userId: 1, title: 'Task 2', status: 'Todo', priority: 2, dependencies: [1], subTasks: [] }
      ];

      taskManager.addTasksBatch(tasks);
      const hasCycle = taskManager.hasCircularDependencies();
      
      expect(hasCycle).toBe(false);
    });

    test('should calculate critical path', () => {
      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Todo', priority: 1, dependencies: [], subTasks: [], delay: 2 },
        { id: 2, userId: 1, title: 'Task 2', status: 'Todo', priority: 2, dependencies: [1], subTasks: [], delay: 3 },
        { id: 3, userId: 1, title: 'Task 3', status: 'Todo', priority: 3, dependencies: [1], subTasks: [], delay: 1 }
      ];

      taskManager.addTasksBatch(tasks);
      const criticalPath = taskManager.getCriticalPath();
      
      expect(criticalPath.length).toBeGreaterThan(0);
      expect(criticalPath).toContain(1);
    });
  });

  describe('Task Queries', () => {
    test('should get pending tasks', () => {
      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Todo', priority: 1, dependencies: [], subTasks: [] },
        { id: 2, userId: 1, title: 'Task 2', status: 'Done', priority: 2, dependencies: [], subTasks: [] },
        { id: 3, userId: 1, title: 'Task 3', status: 'InProgress', priority: 3, dependencies: [], subTasks: [] }
      ];

      taskManager.addTasksBatch(tasks);
      const pending = taskManager.getPendingTasks();
      
      expect(pending.length).toBe(2);
    });

    test('should get high priority tasks', () => {
      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Todo', priority: 2, dependencies: [], subTasks: [] },
        { id: 2, userId: 1, title: 'Task 2', status: 'Todo', priority: 4, dependencies: [], subTasks: [] },
        { id: 3, userId: 1, title: 'Task 3', status: 'Done', priority: 5, dependencies: [], subTasks: [] }
      ];

      taskManager.addTasksBatch(tasks);
      const highPriority = taskManager.getHighPriorityTasks(3);
      
      expect(highPriority.length).toBe(1);
      expect(highPriority[0].id).toBe(2);
    });

    test('should get tasks by user', () => {
      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Todo', priority: 1, dependencies: [], subTasks: [] },
        { id: 2, userId: 2, title: 'Task 2', status: 'Todo', priority: 2, dependencies: [], subTasks: [] },
        { id: 3, userId: 1, title: 'Task 3', status: 'Todo', priority: 3, dependencies: [], subTasks: [] }
      ];

      taskManager.addTasksBatch(tasks);
      const userTasks = taskManager.getTasksByUser(1);
      
      expect(userTasks.length).toBe(2);
    });

    test('should get tasks by status', () => {
      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Todo', priority: 1, dependencies: [], subTasks: [] },
        { id: 2, userId: 1, title: 'Task 2', status: 'InProgress', priority: 2, dependencies: [], subTasks: [] },
        { id: 3, userId: 1, title: 'Task 3', status: 'Todo', priority: 3, dependencies: [], subTasks: [] }
      ];

      taskManager.addTasksBatch(tasks);
      const todoTasks = taskManager.getTasksByStatus('Todo');
      
      expect(todoTasks.length).toBe(2);
    });
  });

  describe('Task Assignment', () => {
    test('should assign task to user', () => {
      const task: Task = {
        id: 1,
        userId: 1,
        title: 'Test Task',
        status: 'Todo',
        priority: 3,
        dependencies: [],
        subTasks: []
      };

      taskManager.addTask(task);
      const result = taskManager.assignTask(1, 2);
      
      expect(result).toBe(true);
      expect(taskManager.getTask(1)?.userId).toBe(2);
    });

    test('should assign tasks in batch', () => {
      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Todo', priority: 1, dependencies: [], subTasks: [] },
        { id: 2, userId: 1, title: 'Task 2', status: 'Todo', priority: 2, dependencies: [], subTasks: [] }
      ];

      taskManager.addTasksBatch(tasks);
      
      const result = taskManager.assignTasksBatch([
        { taskId: 1, userId: 2 },
        { taskId: 2, userId: 3 }
      ]);
      
      expect(result.success).toBe(2);
      expect(taskManager.getTask(1)?.userId).toBe(2);
      expect(taskManager.getTask(2)?.userId).toBe(3);
    });
  });

  describe('Statistics', () => {
    test('should calculate correct statistics', () => {
      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Done', priority: 3, dependencies: [], subTasks: [] },
        { id: 2, userId: 1, title: 'Task 2', status: 'InProgress', priority: 4, dependencies: [], subTasks: [] },
        { id: 3, userId: 1, title: 'Task 3', status: 'Todo', priority: 2, dependencies: [], subTasks: [] }
      ];

      taskManager.addTasksBatch(tasks);
      const stats = taskManager.getStats();
      
      expect(stats.totalTasks).toBe(3);
      expect(stats.completedTasks).toBe(1);
      expect(stats.inProgressTasks).toBe(1);
      expect(stats.todoTasks).toBe(1);
      expect(stats.averagePriority).toBe(3);
      expect(stats.completionRate).toBeCloseTo(33.33, 1);
    });

    test('should cache statistics', () => {
      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Done', priority: 3, dependencies: [], subTasks: [] }
      ];

      taskManager.addTasksBatch(tasks);
      
      const stats1 = taskManager.getStats();
      const stats2 = taskManager.getStats();
      
      expect(stats1).toBe(stats2); // Should return same object from cache
    });
  });

  describe('Event Emission', () => {
    test('should emit taskAdded event', (done) => {
      const task: Task = {
        id: 1,
        userId: 1,
        title: 'Test Task',
        status: 'Todo',
        priority: 3,
        dependencies: [],
        subTasks: []
      };

      taskManager.on('taskAdded', (addedTask: Task) => {
        expect(addedTask.id).toBe(1);
        done();
      });

      taskManager.addTask(task);
    });

    test('should emit taskCompleted event', (done) => {
      const task: Task = {
        id: 1,
        userId: 1,
        title: 'Test Task',
        status: 'Todo',
        priority: 3,
        dependencies: [],
        subTasks: []
      };

      taskManager.addTask(task);
      taskManager.setTaskStatus(1, 'InProgress');

      taskManager.on('taskCompleted', (completedTask: Task) => {
        expect(completedTask.id).toBe(1);
        done();
      });

      taskManager.setTaskStatus(1, 'Done');
    });

    test('should emit taskStatusChanged event', (done) => {
      const task: Task = {
        id: 1,
        userId: 1,
        title: 'Test Task',
        status: 'Todo',
        priority: 3,
        dependencies: [],
        subTasks: []
      };

      taskManager.addTask(task);

      taskManager.on('taskStatusChanged', (event: any) => {
        expect(event.taskId).toBe(1);
        expect(event.oldStatus).toBe('Todo');
        expect(event.newStatus).toBe('InProgress');
        done();
      });

      taskManager.setTaskStatus(1, 'InProgress');
    });
  });

  describe('Concurrent Progress Simulation', () => {
    test('should simulate concurrent progress', async () => {
      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Todo', priority: 3, dependencies: [], subTasks: [], delay: 0 },
        { id: 2, userId: 1, title: 'Task 2', status: 'Todo', priority: 4, dependencies: [], subTasks: [], delay: 0 },
        { id: 3, userId: 1, title: 'Task 3', status: 'Todo', priority: 2, dependencies: [], subTasks: [], delay: 0 }
      ];

      taskManager.addTasksBatch(tasks);
      await taskManager.simulateConcurrentProgress(2, 50, 5);
      
      const stats = taskManager.getStats();
      expect(stats.completedTasks).toBeGreaterThan(0);
    }, 10000);
  });
});

// ============================================================================
// DASHBOARD TESTS
// ============================================================================

describe('Dashboard', () => {
  let dashboard: Dashboard;

  beforeEach(() => {
    dashboard = new Dashboard();
  });

  describe('Heavy Computation', () => {
    test('should compute heavy calculation', () => {
      const result = dashboard.heavyComputation(100000);
      expect(result).toBeGreaterThan(0);
    });

    test('should cache computation results', () => {
      const start1 = Date.now();
      const result1 = dashboard.heavyComputation(1000000);
      const time1 = Date.now() - start1;

      const start2 = Date.now();
      const result2 = dashboard.heavyComputation(1000000);
      const time2 = Date.now() - start2;

      expect(result1).toBe(result2);
      expect(time2).toBeLessThan(time1); // Cached result should be faster
    });
  });

  describe('User Statistics', () => {
    test('should calculate user stats correctly', () => {
      // Manually add some users and tasks for testing
      const mockUsers = [
        { id: 1, name: 'User 1', email: 'user1@test.com', isActive: true },
        { id: 2, name: 'User 2', email: 'user2@test.com', isActive: true }
      ];

      mockUsers.forEach(u => dashboard['users'].set(u.id, u));

      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Done', priority: 3, dependencies: [], subTasks: [] },
        { id: 2, userId: 1, title: 'Task 2', status: 'Todo', priority: 2, dependencies: [], subTasks: [] },
        { id: 3, userId: 2, title: 'Task 3', status: 'Done', priority: 4, dependencies: [], subTasks: [] }
      ];

      dashboard.taskManager.addTasksBatch(tasks);
      const userStats = dashboard.getUserStats();

      expect(userStats.length).toBe(2);
      expect(userStats[0].totalTasks).toBe(2);
      expect(userStats[0].completedTasks).toBe(1);
      expect(userStats[0].completionRate).toBe(50);
    });

    test('should get top performers', () => {
      const mockUsers = [
        { id: 1, name: 'User 1', email: 'user1@test.com', isActive: true },
        { id: 2, name: 'User 2', email: 'user2@test.com', isActive: true }
      ];

      mockUsers.forEach(u => dashboard['users'].set(u.id, u));

      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Done', priority: 3, dependencies: [], subTasks: [] },
        { id: 2, userId: 1, title: 'Task 2', status: 'Done', priority: 2, dependencies: [], subTasks: [] },
        { id: 3, userId: 2, title: 'Task 3', status: 'Done', priority: 4, dependencies: [], subTasks: [] },
        { id: 4, userId: 2, title: 'Task 4', status: 'Todo', priority: 1, dependencies: [], subTasks: [] }
      ];

      dashboard.taskManager.addTasksBatch(tasks);
      const topPerformers = dashboard.getTopPerformers(2);

      expect(topPerformers.length).toBe(2);
      expect(topPerformers[0].completionRate).toBeGreaterThanOrEqual(topPerformers[1].completionRate);
    });
  });

  describe('Data Export', () => {
    test('should export data correctly', () => {
      const mockUsers = [
        { id: 1, name: 'User 1', email: 'user1@test.com', isActive: true }
      ];

      mockUsers.forEach(u => dashboard['users'].set(u.id, u));

      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Done', priority: 3, dependencies: [], subTasks: [] }
      ];

      dashboard.taskManager.addTasksBatch(tasks);
      const exportedData = dashboard.exportData();

      expect(exportedData.users.length).toBe(1);
      expect(exportedData.tasks.length).toBe(1);
      expect(exportedData.stats).toBeDefined();
    });
  });

  describe('Analytics Report', () => {
    test('should generate analytics report', () => {
      const mockUsers = [
        { id: 1, name: 'User 1', email: 'user1@test.com', isActive: true }
      ];

      mockUsers.forEach(u => dashboard['users'].set(u.id, u));

      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Done', priority: 3, dependencies: [], subTasks: [], delay: 1 },
        { id: 2, userId: 1, title: 'Task 2', status: 'Todo', priority: 2, dependencies: [1], subTasks: [] }
      ];

      dashboard.taskManager.addTasksBatch(tasks);
      const report = dashboard.generateAnalyticsReport();

      expect(report).toContain('COMPREHENSIVE ANALYTICS REPORT');
      expect(report).toContain('OVERALL STATISTICS');
      expect(report).toContain('TOP PERFORMERS');
      expect(report).toContain('CRITICAL PATH');
    });
  });

  describe('Report Printing', () => {
    test('should print report without errors', () => {
      const mockUsers = [
        { id: 1, name: 'User 1', email: 'user1@test.com', isActive: true }
      ];

      mockUsers.forEach(u => dashboard['users'].set(u.id, u));

      const tasks: Task[] = [
        { id: 1, userId: 1, title: 'Task 1', status: 'Done', priority: 3, dependencies: [], subTasks: [] }
      ];

      dashboard.taskManager.addTasksBatch(tasks);

      // Should not throw
      expect(() => dashboard.printReport()).not.toThrow();
    });
  });
});

// ============================================================================
// INTEGRATION TESTS
// ============================================================================

describe('Integration Tests', () => {
  test('should handle complex workflow with dependencies', async () => {
    const taskManager = new TaskManager();

    const tasks: Task[] = [
      { id: 1, userId: 1, title: 'Design', status: 'Todo', priority: 5, dependencies: [], subTasks: [], delay: 0 },
      { id: 2, userId: 1, title: 'Frontend', status: 'Todo', priority: 4, dependencies: [1], subTasks: [], delay: 0 },
      { id: 3, userId: 1, title: 'Backend', status: 'Todo', priority: 4, dependencies: [1], subTasks: [], delay: 0 },
      { id: 4, userId: 1, title: 'Integration', status: 'Todo', priority: 3, dependencies: [2, 3], subTasks: [], delay: 0 },
      { id: 5, userId: 1, title: 'Testing', status: 'Todo', priority: 2, dependencies: [4], subTasks: [], delay: 0 }
    ];

    taskManager.addTasksBatch(tasks);

    // Verify topological order
    const order = taskManager.getTopologicalOrder();
    expect(order[0]).toBe(1); // Design should be first
    expect(order[order.length - 1]).toBe(5); // Testing should be last

    // Complete tasks in order
    taskManager.setTaskStatus(1, 'InProgress');
    taskManager.setTaskStatus(1, 'Done');

    // Now tasks 2 and 3 should be ready
    const readyTasks = taskManager.getReadyTasks();
    expect(readyTasks.length).toBe(2);
    expect(readyTasks.map(t => t.id).sort()).toEqual([2, 3]);

    // Complete frontend and backend
    taskManager.setTaskStatus(2, 'InProgress');
    taskManager.setTaskStatus(2, 'Done');
    taskManager.setTaskStatus(3, 'InProgress');
    taskManager.setTaskStatus(3, 'Done');

    // Now integration should be ready
    const readyTasks2 = taskManager.getReadyTasks();
    expect(readyTasks2.length).toBe(1);
    expect(readyTasks2[0].id).toBe(4);
  });

  test('should handle subtasks correctly', () => {
    const taskManager = new TaskManager();

    const parent: Task = {
      id: 1,
      userId: 1,
      title: 'Parent',
      status: 'Todo',
      priority: 5,
      dependencies: [],
      subTasks: []
    };

    const child1: Task = {
      id: 2,
      userId: 1,
      title: 'Child 1',
      status: 'Todo',
      priority: 4,
      dependencies: [],
      subTasks: []
    };

    const child2: Task = {
      id: 3,
      userId: 1,
      title: 'Child 2',
      status: 'Todo',
      priority: 4,
      dependencies: [],
      subTasks: []
    };

    taskManager.addTask(parent);
    taskManager.addSubTask(1, child1);
    taskManager.addSubTask(1, child2);

    expect(taskManager.getTask(1)?.subTasks.length).toBe(2);
    expect(taskManager.getTask(2)?.dependencies).toContain(1);
    expect(taskManager.getTask(3)?.dependencies).toContain(1);

    // Complete parent
    taskManager.setTaskStatus(1, 'InProgress');
    taskManager.setTaskStatus(1, 'Done');

    // Children should have auto-progressed to InProgress since they have no other dependencies
    expect(taskManager.getTask(2)?.status).toBe('InProgress');
    expect(taskManager.getTask(3)?.status).toBe('InProgress');
  });

  test('should handle batch operations efficiently', () => {
    const taskManager = new TaskManager();

    // Create 100 tasks
    const tasks: Task[] = [];
    for (let i = 1; i <= 100; i++) {
      tasks.push({
        id: i,
        userId: (i % 10) + 1,
        title: `Task ${i}`,
        status: 'Todo',
        priority: Math.floor(Math.random() * 5),
        dependencies: [],
        subTasks: []
      });
    }

    taskManager.addTasksBatch(tasks);

    const stats = taskManager.getStats();
    expect(stats.totalTasks).toBe(100);

    // Batch status update
    const updates = tasks.slice(0, 50).map(t => ({ taskId: t.id, status: 'InProgress' as TaskStatus }));
    const result = taskManager.setTaskStatusBatch(updates);

    expect(result.success).toBe(50);
    expect(taskManager.getTasksByStatus('InProgress').length).toBe(50);
  });

  test('should complete full lifecycle with events', (done) => {
    const taskManager = new TaskManager();
    const events: string[] = [];

    taskManager.on('taskAdded', () => events.push('added'));
    taskManager.on('taskStatusChanged', () => events.push('statusChanged'));
    taskManager.on('taskCompleted', () => events.push('completed'));

    const task: Task = {
      id: 1,
      userId: 1,
      title: 'Test',
      status: 'Todo',
      priority: 3,
      dependencies: [],
      subTasks: []
    };

    taskManager.addTask(task);

    setTimeout(() => {
      taskManager.setTaskStatus(1, 'InProgress');
      
      setTimeout(() => {
        taskManager.setTaskStatus(1, 'Done');
        
        setTimeout(() => {
          expect(events).toContain('added');
          expect(events).toContain('statusChanged');
          expect(events).toContain('completed');
          expect(events.length).toBeGreaterThanOrEqual(3);
          done();
        }, 50);
      }, 50);
    }, 50);
  });
});

console.log('All tests defined successfully!');
