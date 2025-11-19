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
};

class TaskManager {
  private tasks: Map<number, Task> = new Map();
  private dependencyGraph: Map<number, number[]> = new Map();

  addTask(task: Task): void {
    if (this.tasks.has(task.id)) return;
    this.tasks.set(task.id, task);
    this.dependencyGraph.set(task.id, task.dependencies.slice());
  }

  private canStart(task: Task): boolean {
    return task.dependencies.every(depId => this.tasks.get(depId)?.status === 'Done');
  }

  setTaskStatus(taskId: number, status: TaskStatus): void {
    const task = this.tasks.get(taskId);
    if (!task) return;
    if (status === 'InProgress' && !this.canStart(task)) return;
    task.status = status;
    task.subTasks.forEach(st => {
      if (this.canStart(st)) this.setTaskStatus(st.id, 'InProgress');
    });
  }

  getPendingTasks(): Task[] {
    return Array.from(this.tasks.values()).filter(t => t.status !== 'Done');
  }

  getHighPriorityTasks(minPriority: number = 3): Task[] {
    return Array.from(this.tasks.values()).filter(t => t.priority >= minPriority && t.status !== 'Done');
  }

  async simulateConcurrentProgress(concurrency: number = 3, interval: number = 300, steps: number = 20): Promise<void> {
    for (let step = 0; step < steps; step++) {
      await new Promise(res => setTimeout(res, interval));
      const pending = this.getPendingTasks().sort((a,b)=>b.priority-a.priority);
      if (pending.length === 0) break;
      const tasksToRun = pending.slice(0, concurrency);
      tasksToRun.forEach(t => {
        if (t.delay && t.delay > 0) {
          t.delay--;
        } else {
          this.setTaskStatus(t.id, 'Done');
        }
      });
    }
  }

  assignTask(taskId: number, userId: number): void {
    const task = this.tasks.get(taskId);
    if (task) task.userId = userId;
  }

  getTasksByUser(userId: number): Task[] {
    return Array.from(this.tasks.values()).filter(t => t.userId === userId);
  }

  addSubTask(parentId: number, subTask: Task): void {
    const parent = this.tasks.get(parentId);
    if (!parent) return;
    parent.subTasks.push(subTask);
    subTask.dependencies.push(parentId);
    this.addTask(subTask);
  }
}

class Dashboard {
  private users: Map<number, User> = new Map();
  taskManager = new TaskManager();

  async fetchUsers(): Promise<void> {
    const res = await fetch("https://jsonplaceholder.typicode.com/users");
    const data: User[] = await res.json();
    data.forEach(u => this.users.set(u.id, u));
  }

  async fetchTasks(): Promise<void> {
    const res = await fetch("https://jsonplaceholder.typicode.com/todos");
    const data: Task[] = await res.json();
    data.forEach(t => {
      this.taskManager.addTask({
        ...t,
        status: 'Todo',
        priority: Math.floor(Math.random() * 5),
        dependencies: [],
        subTasks: []
      });
    });
  }

  getActiveUsers(): User[] {
    return Array.from(this.users.values()).filter(u => u.isActive);
  }

  printReport(): void {
    this.users.forEach(u => {
      const userTasks = this.taskManager.getTasksByUser(u.id);
      const doneCount = userTasks.filter(t => t.status === 'Done').length;
      console.log(`${u.name} (${u.email}) - Done ${doneCount}/${userTasks.length}`);
    });
  }

  heavyComputation(): number {
    let sum = 0;
    for (let i = 0; i < 5_000_000; i++) sum += Math.sqrt(i);
    return sum;
  }
}

(async () => {
  const dashboard = new Dashboard();
  await dashboard.fetchUsers();
  await dashboard.fetchTasks();

  const tasks = dashboard.taskManager.getTasksByUser(1);
  if (tasks.length >= 2) {
    dashboard.taskManager.addSubTask(tasks[0].id, { ...tasks[1], id: 2001, subTasks: [], dependencies: [tasks[0].id], status: 'Todo', priority: 4 });
  }

  dashboard.taskManager.assignTask(2001, 2);
  await dashboard.taskManager.simulateConcurrentProgress(5, 200, 25);

  dashboard.printReport();
  console.log("Heavy computation result:", dashboard.heavyComputation());
})();
