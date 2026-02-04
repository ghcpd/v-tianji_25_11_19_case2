import { EventEmitter } from 'events';

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

type User = {
  id: number;
  name: string;
  email: string;
  isActive: boolean;
};

type TaskStatus = 'Todo' | 'InProgress' | 'Done';

type Task = {
  id: number;
  userId: number;
  title: string;
  status: TaskStatus;
  priority: number;
  dependencies: number[];
  subTasks: Task[];
  delay?: number;
  createdAt?: Date;
  completedAt?: Date;
};

type TaskEvent = 'taskAdded' | 'taskStatusChanged' | 'taskCompleted' | 'dependenciesResolved';

interface TaskStats {
  totalTasks: number;
  completedTasks: number;
  inProgressTasks: number;
  todoTasks: number;
  averagePriority: number;
  completionRate: number;
}

interface UserStats {
  userId: number;
  userName: string;
  totalTasks: number;
  completedTasks: number;
  completionRate: number;
  averageCompletionTime?: number;
}

// ============================================================================
// ENHANCED TASK MANAGER
// ============================================================================

class TaskManager extends EventEmitter {
  private tasks: Map<number, Task> = new Map();
  private dependencyGraph: Map<number, number[]> = new Map();
  private reverseDependencyGraph: Map<number, number[]> = new Map();
  
  // Performance optimization: caches
  private canStartCache: Map<number, boolean> = new Map();
  private topologicalOrderCache: number[] | null = null;
  private statsCache: TaskStats | null = null;
  private statsCacheTimestamp: number = 0;
  private readonly STATS_CACHE_TTL = 5000; // 5 seconds

  constructor() {
    super();
  }

  /**
   * Add a task to the system with automatic dependency graph building
   */
  addTask(task: Task): void {
    if (this.tasks.has(task.id)) return;
    
    // Add creation timestamp
    if (!task.createdAt) {
      task.createdAt = new Date();
    }
    
    this.tasks.set(task.id, task);
    this.dependencyGraph.set(task.id, task.dependencies.slice());
    
    // Build reverse dependency graph for faster lookups
    task.dependencies.forEach(depId => {
      if (!this.reverseDependencyGraph.has(depId)) {
        this.reverseDependencyGraph.set(depId, []);
      }
      this.reverseDependencyGraph.get(depId)!.push(task.id);
    });
    
    this.invalidateCaches();
    this.emit('taskAdded', task);
  }

  /**
   * Batch add tasks - more efficient than adding one by one
   */
  addTasksBatch(tasks: Task[]): void {
    tasks.forEach(task => {
      if (this.tasks.has(task.id)) return;
      
      if (!task.createdAt) {
        task.createdAt = new Date();
      }
      
      this.tasks.set(task.id, task);
      this.dependencyGraph.set(task.id, task.dependencies.slice());
      
      task.dependencies.forEach(depId => {
        if (!this.reverseDependencyGraph.has(depId)) {
          this.reverseDependencyGraph.set(depId, []);
        }
        this.reverseDependencyGraph.get(depId)!.push(task.id);
      });
    });
    
    this.invalidateCaches();
    tasks.forEach(task => this.emit('taskAdded', task));
  }

  /**
   * Check if a task can start (all dependencies are done)
   * Uses caching for performance
   */
  private canStart(task: Task): boolean {
    const cached = this.canStartCache.get(task.id);
    if (cached !== undefined) return cached;
    
    const result = task.dependencies.every(depId => {
      const dep = this.tasks.get(depId);
      return dep?.status === 'Done';
    });
    
    this.canStartCache.set(task.id, result);
    return result;
  }

  /**
   * Set task status with improved logic and event emission
   */
  setTaskStatus(taskId: number, status: TaskStatus): boolean {
    const task = this.tasks.get(taskId);
    if (!task) return false;
    
    const oldStatus = task.status;
    
    // Validate state transition
    if (status === 'InProgress' && !this.canStart(task)) return false;
    if (status === 'Done' && oldStatus === 'Todo') {
      // Must go through InProgress first
      return false;
    }
    
    task.status = status;
    
    if (status === 'Done') {
      task.completedAt = new Date();
    }
    
    this.invalidateCaches();
    this.emit('taskStatusChanged', { taskId, oldStatus, newStatus: status });
    
    if (status === 'Done') {
      this.emit('taskCompleted', task);
      // Unlock dependent tasks
      this.unlockDependentTasks(taskId);
    }
    
    // Auto-progress subtasks
    task.subTasks.forEach(st => {
      if (this.canStart(st) && st.status === 'Todo') {
        this.setTaskStatus(st.id, 'InProgress');
      }
    });
    
    return true;
  }

  /**
   * Batch update task statuses - more efficient
   */
  setTaskStatusBatch(updates: Array<{ taskId: number; status: TaskStatus }>): { success: number; failed: number } {
    let success = 0;
    let failed = 0;
    
    updates.forEach(({ taskId, status }) => {
      if (this.setTaskStatus(taskId, status)) {
        success++;
      } else {
        failed++;
      }
    });
    
    return { success, failed };
  }

  /**
   * Unlock tasks that were waiting for this dependency
   */
  private unlockDependentTasks(taskId: number): void {
    const dependents = this.reverseDependencyGraph.get(taskId) || [];
    dependents.forEach(depTaskId => {
      const depTask = this.tasks.get(depTaskId);
      if (depTask && this.canStart(depTask)) {
        this.emit('dependenciesResolved', depTask);
      }
    });
  }

  /**
   * Get pending tasks (not done)
   */
  getPendingTasks(): Task[] {
    return Array.from(this.tasks.values()).filter(t => t.status !== 'Done');
  }

  /**
   * Get high priority tasks with configurable threshold
   */
  getHighPriorityTasks(minPriority: number = 3): Task[] {
    return Array.from(this.tasks.values())
      .filter(t => t.priority >= minPriority && t.status !== 'Done');
  }

  /**
   * Get tasks ready to start (all dependencies done, currently Todo)
   */
  getReadyTasks(): Task[] {
    return Array.from(this.tasks.values())
      .filter(t => t.status === 'Todo' && this.canStart(t));
  }

  /**
   * Topological sort of tasks based on dependencies
   * Returns tasks in execution order
   */
  getTopologicalOrder(): number[] {
    if (this.topologicalOrderCache) {
      return this.topologicalOrderCache;
    }
    
    const inDegree = new Map<number, number>();
    const queue: number[] = [];
    const result: number[] = [];
    
    // Initialize in-degrees
    this.tasks.forEach((task, id) => {
      inDegree.set(id, task.dependencies.length);
      if (task.dependencies.length === 0) {
        queue.push(id);
      }
    });
    
    // Kahn's algorithm
    while (queue.length > 0) {
      const taskId = queue.shift()!;
      result.push(taskId);
      
      const dependents = this.reverseDependencyGraph.get(taskId) || [];
      dependents.forEach(depId => {
        const degree = inDegree.get(depId)! - 1;
        inDegree.set(depId, degree);
        if (degree === 0) {
          queue.push(depId);
        }
      });
    }
    
    // Check for cycles
    if (result.length !== this.tasks.size) {
      console.warn('Circular dependency detected in task graph');
    }
    
    this.topologicalOrderCache = result;
    return result;
  }

  /**
   * Detect circular dependencies in the task graph
   */
  hasCircularDependencies(): boolean {
    const visited = new Set<number>();
    const recStack = new Set<number>();
    
    const hasCycle = (taskId: number): boolean => {
      visited.add(taskId);
      recStack.add(taskId);
      
      const deps = this.dependencyGraph.get(taskId) || [];
      for (const depId of deps) {
        if (!visited.has(depId)) {
          if (hasCycle(depId)) return true;
        } else if (recStack.has(depId)) {
          return true;
        }
      }
      
      recStack.delete(taskId);
      return false;
    };
    
    for (const taskId of this.tasks.keys()) {
      if (!visited.has(taskId)) {
        if (hasCycle(taskId)) return true;
      }
    }
    
    return false;
  }

  /**
   * Enhanced concurrent progress simulation with smart scheduling
   */
  async simulateConcurrentProgress(
    concurrency: number = 3,
    interval: number = 300,
    steps: number = 20
  ): Promise<void> {
    for (let step = 0; step < steps; step++) {
      await new Promise(res => setTimeout(res, interval));
      
      // Get tasks ready to work on, sorted by priority
      const ready = this.getReadyTasks()
        .concat(this.getPendingTasks().filter(t => t.status === 'InProgress'))
        .sort((a, b) => {
          // First by priority (higher first)
          if (b.priority !== a.priority) return b.priority - a.priority;
          // Then by number of dependents (more dependents = higher priority)
          const aDeps = this.reverseDependencyGraph.get(a.id)?.length || 0;
          const bDeps = this.reverseDependencyGraph.get(b.id)?.length || 0;
          return bDeps - aDeps;
        });
      
      if (ready.length === 0) break;
      
      const tasksToRun = ready.slice(0, concurrency);
      
      // Process tasks concurrently
      await Promise.all(tasksToRun.map(async t => {
        if (t.status === 'Todo') {
          this.setTaskStatus(t.id, 'InProgress');
        }
        
        if (t.delay && t.delay > 0) {
          t.delay--;
        } else {
          this.setTaskStatus(t.id, 'Done');
        }
      }));
    }
  }

  /**
   * Auto-schedule tasks based on dependencies and priorities
   */
  async autoSchedule(concurrency: number = 5): Promise<void> {
    const order = this.getTopologicalOrder();
    
    for (const taskId of order) {
      const task = this.tasks.get(taskId);
      if (!task || task.status === 'Done') continue;
      
      // Wait for dependencies
      while (!this.canStart(task)) {
        await new Promise(res => setTimeout(res, 100));
      }
      
      // Start task
      if (task.status === 'Todo') {
        this.setTaskStatus(taskId, 'InProgress');
      }
      
      // Simulate work
      const workTime = task.delay || 1;
      for (let i = 0; i < workTime; i++) {
        await new Promise(res => setTimeout(res, 100));
      }
      
      this.setTaskStatus(taskId, 'Done');
    }
  }

  /**
   * Assign a task to a user
   */
  assignTask(taskId: number, userId: number): boolean {
    const task = this.tasks.get(taskId);
    if (!task) return false;
    task.userId = userId;
    return true;
  }

  /**
   * Batch assign tasks to users
   */
  assignTasksBatch(assignments: Array<{ taskId: number; userId: number }>): { success: number; failed: number } {
    let success = 0;
    let failed = 0;
    
    assignments.forEach(({ taskId, userId }) => {
      if (this.assignTask(taskId, userId)) {
        success++;
      } else {
        failed++;
      }
    });
    
    return { success, failed };
  }

  /**
   * Get all tasks assigned to a user
   */
  getTasksByUser(userId: number): Task[] {
    return Array.from(this.tasks.values()).filter(t => t.userId === userId);
  }

  /**
   * Get tasks by status
   */
  getTasksByStatus(status: TaskStatus): Task[] {
    return Array.from(this.tasks.values()).filter(t => t.status === status);
  }

  /**
   * Add a subtask to a parent task
   */
  addSubTask(parentId: number, subTask: Task): boolean {
    const parent = this.tasks.get(parentId);
    if (!parent) return false;
    
    parent.subTasks.push(subTask);
    if (!subTask.dependencies.includes(parentId)) {
      subTask.dependencies.push(parentId);
    }
    this.addTask(subTask);
    return true;
  }

  /**
   * Get task statistics with caching
   */
  getStats(): TaskStats {
    const now = Date.now();
    if (this.statsCache && (now - this.statsCacheTimestamp) < this.STATS_CACHE_TTL) {
      return this.statsCache;
    }
    
    const tasks = Array.from(this.tasks.values());
    const totalTasks = tasks.length;
    const completedTasks = tasks.filter(t => t.status === 'Done').length;
    const inProgressTasks = tasks.filter(t => t.status === 'InProgress').length;
    const todoTasks = tasks.filter(t => t.status === 'Todo').length;
    const averagePriority = totalTasks > 0 
      ? tasks.reduce((sum, t) => sum + t.priority, 0) / totalTasks 
      : 0;
    const completionRate = totalTasks > 0 ? (completedTasks / totalTasks) * 100 : 0;
    
    this.statsCache = {
      totalTasks,
      completedTasks,
      inProgressTasks,
      todoTasks,
      averagePriority,
      completionRate
    };
    this.statsCacheTimestamp = now;
    
    return this.statsCache;
  }

  /**
   * Get a specific task by ID
   */
  getTask(taskId: number): Task | undefined {
    return this.tasks.get(taskId);
  }

  /**
   * Get all tasks
   */
  getAllTasks(): Task[] {
    return Array.from(this.tasks.values());
  }

  /**
   * Clear all caches
   */
  private invalidateCaches(): void {
    this.canStartCache.clear();
    this.topologicalOrderCache = null;
    this.statsCache = null;
  }

  /**
   * Get critical path (longest chain of dependencies)
   */
  getCriticalPath(): number[] {
    const distances = new Map<number, number>();
    const parents = new Map<number, number>();
    
    // Initialize distances
    this.tasks.forEach((_, id) => distances.set(id, 0));
    
    // Process in topological order
    const order = this.getTopologicalOrder();
    
    order.forEach(taskId => {
      const task = this.tasks.get(taskId)!;
      const currentDist = distances.get(taskId)!;
      
      const dependents = this.reverseDependencyGraph.get(taskId) || [];
      dependents.forEach(depId => {
        const newDist = currentDist + (task.delay || 1);
        if (newDist > distances.get(depId)!) {
          distances.set(depId, newDist);
          parents.set(depId, taskId);
        }
      });
    });
    
    // Find task with maximum distance
    let maxDist = 0;
    let endTask = order[0];
    distances.forEach((dist, taskId) => {
      if (dist > maxDist) {
        maxDist = dist;
        endTask = taskId;
      }
    });
    
    // Reconstruct path
    const path: number[] = [];
    let current: number | undefined = endTask;
    while (current !== undefined) {
      path.unshift(current);
      current = parents.get(current);
    }
    
    return path;
  }
}

// ============================================================================
// ENHANCED DASHBOARD
// ============================================================================

class Dashboard {
  private users: Map<number, User> = new Map();
  taskManager = new TaskManager();
  private analyticsCache: Map<string, any> = new Map();
  
  constructor() {
    // Set up event listeners for real-time tracking
    this.taskManager.on('taskCompleted', (task: Task) => {
      this.analyticsCache.clear(); // Invalidate analytics cache
    });
  }

  /**
   * Fetch users from API
   */
  async fetchUsers(): Promise<void> {
    const res = await fetch("https://jsonplaceholder.typicode.com/users");
    const data = await res.json() as any[];
    data.forEach(u => this.users.set(u.id, {
      id: u.id,
      name: u.name,
      email: u.email,
      isActive: true // API doesn't provide this, default to true
    }));
  }

  /**
   * Fetch tasks from API with enhanced mapping
   */
  async fetchTasks(): Promise<void> {
    const res = await fetch("https://jsonplaceholder.typicode.com/todos");
    const data = await res.json() as any[];
    
    const tasks: Task[] = data.map(t => ({
      id: t.id,
      userId: t.userId,
      title: t.title,
      status: t.completed ? 'Done' : 'Todo',
      priority: Math.floor(Math.random() * 5),
      dependencies: [],
      subTasks: [],
      delay: Math.floor(Math.random() * 3)
    }));
    
    this.taskManager.addTasksBatch(tasks);
  }

  /**
   * Get active users
   */
  getActiveUsers(): User[] {
    return Array.from(this.users.values()).filter(u => u.isActive);
  }

  /**
   * Get user by ID
   */
  getUser(userId: number): User | undefined {
    return this.users.get(userId);
  }

  /**
   * Enhanced report with detailed statistics
   */
  printReport(): void {
    console.log('\n========================================');
    console.log('TASK MANAGEMENT SYSTEM - DETAILED REPORT');
    console.log('========================================\n');
    
    const stats = this.taskManager.getStats();
    console.log('OVERALL STATISTICS:');
    console.log(`Total Tasks: ${stats.totalTasks}`);
    console.log(`Completed: ${stats.completedTasks} (${stats.completionRate.toFixed(1)}%)`);
    console.log(`In Progress: ${stats.inProgressTasks}`);
    console.log(`Todo: ${stats.todoTasks}`);
    console.log(`Average Priority: ${stats.averagePriority.toFixed(2)}\n`);
    
    console.log('USER BREAKDOWN:');
    this.users.forEach(u => {
      const userTasks = this.taskManager.getTasksByUser(u.id);
      const doneCount = userTasks.filter(t => t.status === 'Done').length;
      const inProgressCount = userTasks.filter(t => t.status === 'InProgress').length;
      const completionRate = userTasks.length > 0 
        ? ((doneCount / userTasks.length) * 100).toFixed(1)
        : '0.0';
      
      console.log(`${u.name} (${u.email})`);
      console.log(`  Tasks: ${userTasks.length} | Done: ${doneCount} | In Progress: ${inProgressCount} | Rate: ${completionRate}%`);
    });
    
    console.log('\n========================================\n');
  }

  /**
   * Get detailed user statistics
   */
  getUserStats(): UserStats[] {
    const cacheKey = 'userStats';
    if (this.analyticsCache.has(cacheKey)) {
      return this.analyticsCache.get(cacheKey);
    }
    
    const stats = Array.from(this.users.values()).map(user => {
      const tasks = this.taskManager.getTasksByUser(user.id);
      const completedTasks = tasks.filter(t => t.status === 'Done');
      const completionRate = tasks.length > 0 
        ? (completedTasks.length / tasks.length) * 100 
        : 0;
      
      // Calculate average completion time
      const completionTimes = completedTasks
        .filter(t => t.createdAt && t.completedAt)
        .map(t => t.completedAt!.getTime() - t.createdAt!.getTime());
      
      const averageCompletionTime = completionTimes.length > 0
        ? completionTimes.reduce((sum, time) => sum + time, 0) / completionTimes.length
        : undefined;
      
      return {
        userId: user.id,
        userName: user.name,
        totalTasks: tasks.length,
        completedTasks: completedTasks.length,
        completionRate,
        averageCompletionTime
      };
    });
    
    this.analyticsCache.set(cacheKey, stats);
    return stats;
  }

  /**
   * Get top performers (users with highest completion rates)
   */
  getTopPerformers(limit: number = 5): UserStats[] {
    return this.getUserStats()
      .sort((a, b) => b.completionRate - a.completionRate)
      .slice(0, limit);
  }

  /**
   * Optimized heavy computation with memoization
   */
  private computationCache = new Map<number, number>();
  
  heavyComputation(n: number = 5_000_000): number {
    if (this.computationCache.has(n)) {
      return this.computationCache.get(n)!;
    }
    
    // Optimized computation using batch processing
    let sum = 0;
    const batchSize = 10000;
    
    for (let i = 0; i < n; i += batchSize) {
      const end = Math.min(i + batchSize, n);
      for (let j = i; j < end; j++) {
        sum += Math.sqrt(j);
      }
    }
    
    this.computationCache.set(n, sum);
    return sum;
  }

  /**
   * Export data for external analysis
   */
  exportData(): { users: User[]; tasks: Task[]; stats: TaskStats } {
    return {
      users: Array.from(this.users.values()),
      tasks: this.taskManager.getAllTasks(),
      stats: this.taskManager.getStats()
    };
  }

  /**
   * Generate comprehensive analytics report
   */
  generateAnalyticsReport(): string {
    const stats = this.taskManager.getStats();
    const userStats = this.getUserStats();
    const topPerformers = this.getTopPerformers(3);
    const criticalPath = this.taskManager.getCriticalPath();
    
    let report = '='.repeat(60) + '\n';
    report += 'COMPREHENSIVE ANALYTICS REPORT\n';
    report += '='.repeat(60) + '\n\n';
    
    report += '1. OVERALL STATISTICS\n';
    report += '-'.repeat(60) + '\n';
    report += `Total Tasks: ${stats.totalTasks}\n`;
    report += `Completed: ${stats.completedTasks} (${stats.completionRate.toFixed(2)}%)\n`;
    report += `In Progress: ${stats.inProgressTasks}\n`;
    report += `Todo: ${stats.todoTasks}\n`;
    report += `Average Priority: ${stats.averagePriority.toFixed(2)}\n\n`;
    
    report += '2. TOP PERFORMERS\n';
    report += '-'.repeat(60) + '\n';
    topPerformers.forEach((user, index) => {
      report += `${index + 1}. ${user.userName}\n`;
      report += `   Completion Rate: ${user.completionRate.toFixed(2)}%\n`;
      report += `   Tasks: ${user.completedTasks}/${user.totalTasks}\n`;
    });
    report += '\n';
    
    report += '3. CRITICAL PATH\n';
    report += '-'.repeat(60) + '\n';
    report += `Length: ${criticalPath.length} tasks\n`;
    report += `Task IDs: ${criticalPath.join(' → ')}\n\n`;
    
    report += '4. USER SUMMARY\n';
    report += '-'.repeat(60) + '\n';
    userStats.forEach(user => {
      report += `${user.userName}: ${user.completedTasks}/${user.totalTasks} (${user.completionRate.toFixed(1)}%)\n`;
    });
    
    report += '\n' + '='.repeat(60) + '\n';
    
    return report;
  }
}

// ============================================================================
// EXAMPLE USAGE & EXPORTS
// ============================================================================

export { Task, TaskStatus, User, TaskManager, Dashboard, TaskStats, UserStats };

// Main execution (can be commented out for testing)
if (require.main === module) {
  (async () => {
    const dashboard = new Dashboard();
    
    console.log('Fetching users and tasks...');
    await dashboard.fetchUsers();
    await dashboard.fetchTasks();

    const tasks = dashboard.taskManager.getTasksByUser(1);
    if (tasks.length >= 2) {
      dashboard.taskManager.addSubTask(tasks[0].id, {
        ...tasks[1],
        id: 2001,
        subTasks: [],
        dependencies: [tasks[0].id],
        status: 'Todo',
        priority: 4
      });
    }

    dashboard.taskManager.assignTask(2001, 2);
    
    console.log('Simulating concurrent progress...');
    await dashboard.taskManager.simulateConcurrentProgress(5, 100, 30);

    dashboard.printReport();
    
    console.log('\nGenerating analytics report...');
    console.log(dashboard.generateAnalyticsReport());
    
    console.log('\nHeavy computation result:', dashboard.heavyComputation());
  })();
}
