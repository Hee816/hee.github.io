(function initializeSnakeModule(globalScope, factory) {
  const api = factory();

  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }

  if (globalScope) {
    globalScope.SnakeArena = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createSnakeModule() {
  const CONFIG = Object.freeze({
    gridSize: 24,
    startLength: 4,
    startInterval: 140,
    minInterval: 80,
    speedStep: 10,
    foodsPerSpeedUp: 3,
    foodScore: 10,
    enemyCount: 4,
    enemyMoveInterval: 280,
    enemyLifetime: 6000,
    enemyWarningDuration: 1000,
    enemyRespawnDelay: 2000,
    explosionRadius: 2,
    explosionVisualDuration: 350,
    preferredSpawnDistance: 6,
  });

  const DIRECTIONS = Object.freeze({
    up: Object.freeze({ x: 0, y: -1, name: "up" }),
    down: Object.freeze({ x: 0, y: 1, name: "down" }),
    left: Object.freeze({ x: -1, y: 0, name: "left" }),
    right: Object.freeze({ x: 1, y: 0, name: "right" }),
  });

  const samePoint = (left, right) => left.x === right.x && left.y === right.y;
  const copyPoint = (point) => ({ x: point.x, y: point.y });
  const manhattanDistance = (left, right) =>
    Math.abs(left.x - right.x) + Math.abs(left.y - right.y);

  class SnakeGame {
    constructor({ random = Math.random, bestScore = 0, onBestScore = null } = {}) {
      this.random = random;
      this.bestScore = bestScore;
      this.onBestScore = onBestScore;
      this.reset();
    }

    reset() {
      const center = Math.floor(CONFIG.gridSize / 2);
      this.snake = Array.from({ length: CONFIG.startLength }, (_, index) => ({
        x: center - index,
        y: center,
      }));
      this.direction = DIRECTIONS.right;
      this.pendingDirection = DIRECTIONS.right;
      this.directionLocked = false;
      this.status = "ready";
      this.score = 0;
      this.foodsEaten = 0;
      this.moveInterval = CONFIG.startInterval;
      this.moveAccumulator = 0;
      this.enemyMoveAccumulator = 0;
      this.gameTime = 0;
      this.enemies = [];
      this.explosions = [];
      this.food = this.placeFood();

      for (let index = 0; index < CONFIG.enemyCount; index += 1) {
        this.enemies.push(this.createEnemy());
      }
    }

    start() {
      if (this.status === "ready" || this.status === "paused") {
        this.status = "running";
      }
      return this.status;
    }

    pause() {
      if (this.status === "running") {
        this.status = "paused";
      }
      return this.status;
    }

    restart() {
      this.reset();
      return this.snapshot();
    }

    setDirection(directionName) {
      const nextDirection = DIRECTIONS[directionName];
      if (!nextDirection || this.directionLocked || this.status === "gameover") {
        return false;
      }

      const isOpposite =
        nextDirection.x + this.direction.x === 0 &&
        nextDirection.y + this.direction.y === 0;

      if (isOpposite) {
        return false;
      }

      this.pendingDirection = nextDirection;
      this.directionLocked = true;
      return true;
    }

    advance(deltaMs) {
      if (this.status !== "running" || deltaMs <= 0) {
        return this.snapshot();
      }

      this.gameTime += deltaMs;
      this.moveAccumulator += deltaMs;
      this.enemyMoveAccumulator += deltaMs;
      this.updateEnemyLifecycle();

      while (
        this.enemyMoveAccumulator >= CONFIG.enemyMoveInterval &&
        this.status === "running"
      ) {
        this.enemyMoveAccumulator -= CONFIG.enemyMoveInterval;
        this.moveEnemies();
      }

      while (this.moveAccumulator >= this.moveInterval && this.status === "running") {
        this.moveAccumulator -= this.moveInterval;
        this.moveSnake();
      }

      return this.snapshot();
    }

    moveSnake() {
      this.direction = this.pendingDirection;
      this.directionLocked = false;

      const head = this.snake[0];
      const nextHead = {
        x: head.x + this.direction.x,
        y: head.y + this.direction.y,
      };
      const hitsWall =
        nextHead.x < 0 ||
        nextHead.y < 0 ||
        nextHead.x >= CONFIG.gridSize ||
        nextHead.y >= CONFIG.gridSize;
      const eatsFood = samePoint(nextHead, this.food);
      const collisionBody = eatsFood ? this.snake : this.snake.slice(0, -1);
      const hitsSelf = collisionBody.some((segment) => samePoint(segment, nextHead));

      if (hitsWall || hitsSelf || this.hitsHazard(nextHead)) {
        this.endGame();
        return;
      }

      this.snake.unshift(nextHead);

      if (eatsFood) {
        this.score += CONFIG.foodScore;
        this.foodsEaten += 1;

        if (this.score > this.bestScore) {
          this.bestScore = this.score;
          this.onBestScore?.(this.bestScore);
        }

        if (this.foodsEaten % CONFIG.foodsPerSpeedUp === 0) {
          this.moveInterval = Math.max(
            CONFIG.minInterval,
            this.moveInterval - CONFIG.speedStep,
          );
        }

        this.food = this.placeFood();
      } else {
        this.snake.pop();
      }
    }

    hitsHazard(point) {
      const hitsEnemy = this.enemies.some(
        (enemy) =>
          (enemy.state === "active" || enemy.state === "warning") &&
          samePoint(enemy, point),
      );
      const hitsExplosion = this.explosions.some(
        (explosion) =>
          explosion.expiresAt > this.gameTime &&
          manhattanDistance(explosion, point) <= CONFIG.explosionRadius,
      );
      return hitsEnemy || hitsExplosion;
    }

    endGame() {
      this.status = "gameover";
      this.moveAccumulator = 0;
      this.enemyMoveAccumulator = 0;
    }

    createEnemy() {
      const position = this.findEnemyPosition();
      return {
        ...position,
        state: "active",
        spawnedAt: this.gameTime,
        explodedAt: null,
      };
    }

    findEnemyPosition() {
      const validCells = [];
      const preferredCells = [];
      const head = this.snake[0];

      for (let y = 0; y < CONFIG.gridSize; y += 1) {
        for (let x = 0; x < CONFIG.gridSize; x += 1) {
          const point = { x, y };
          if (this.isValidEnemyCell(point)) {
            validCells.push(point);
            if (manhattanDistance(point, head) >= CONFIG.preferredSpawnDistance) {
              preferredCells.push(point);
            }
          }
        }
      }

      const candidates = preferredCells.length > 0 ? preferredCells : validCells;
      if (candidates.length === 0) {
        return { x: 0, y: 0 };
      }
      const index = Math.min(
        candidates.length - 1,
        Math.floor(this.random() * candidates.length),
      );
      return candidates[index];
    }

    isValidEnemyCell(point, ignoredEnemy = null) {
      const onSnake = this.snake.some((segment) => samePoint(segment, point));
      const onFood = this.food && samePoint(this.food, point);
      const onEnemy = this.enemies.some(
        (enemy) =>
          enemy !== ignoredEnemy &&
          enemy.state !== "absent" &&
          samePoint(enemy, point),
      );
      const inBlast = this.explosions.some(
        (explosion) =>
          explosion.expiresAt > this.gameTime &&
          manhattanDistance(explosion, point) <= CONFIG.explosionRadius,
      );
      return !onSnake && !onFood && !onEnemy && !inBlast;
    }

    moveEnemies() {
      const candidateDirections = [
        DIRECTIONS.up,
        DIRECTIONS.right,
        DIRECTIONS.down,
        DIRECTIONS.left,
      ];

      this.enemies.forEach((enemy) => {
        if (enemy.state !== "active") {
          return;
        }

        const candidates = candidateDirections
          .map((direction) => ({
            x: enemy.x + direction.x,
            y: enemy.y + direction.y,
          }))
          .filter(
            (point) =>
              point.x >= 0 &&
              point.y >= 0 &&
              point.x < CONFIG.gridSize &&
              point.y < CONFIG.gridSize &&
              this.isValidEnemyCell(point, enemy),
          );

        if (candidates.length > 0) {
          const index = Math.min(
            candidates.length - 1,
            Math.floor(this.random() * candidates.length),
          );
          enemy.x = candidates[index].x;
          enemy.y = candidates[index].y;
        }
      });
    }

    updateEnemyLifecycle() {
      this.enemies.forEach((enemy) => {
        const age = this.gameTime - enemy.spawnedAt;

        if (
          enemy.state === "active" &&
          age >= CONFIG.enemyLifetime - CONFIG.enemyWarningDuration
        ) {
          enemy.state = "warning";
        }

        if (enemy.state === "warning" && age >= CONFIG.enemyLifetime) {
          enemy.state = "absent";
          enemy.explodedAt = this.gameTime;
          this.explosions.push({
            x: enemy.x,
            y: enemy.y,
            expiresAt: this.gameTime + CONFIG.explosionVisualDuration,
          });

          if (
            this.snake.some(
              (segment) =>
                manhattanDistance(segment, enemy) <= CONFIG.explosionRadius,
            )
          ) {
            this.endGame();
          }
        }

        if (
          enemy.state === "absent" &&
          this.gameTime - enemy.explodedAt >= CONFIG.enemyRespawnDelay
        ) {
          const position = this.findEnemyPosition();
          enemy.x = position.x;
          enemy.y = position.y;
          enemy.state = "active";
          enemy.spawnedAt = this.gameTime;
          enemy.explodedAt = null;
        }
      });

      this.explosions = this.explosions.filter(
        (explosion) => explosion.expiresAt > this.gameTime,
      );
    }

    occupiedPoints() {
      return [
        ...this.snake.map(copyPoint),
        ...this.enemies
          .filter((enemy) => enemy.state !== "absent")
          .map(copyPoint),
      ];
    }

    placeFood() {
      const occupied = this.occupiedPoints();
      const freeCells = [];

      for (let y = 0; y < CONFIG.gridSize; y += 1) {
        for (let x = 0; x < CONFIG.gridSize; x += 1) {
          if (!occupied.some((point) => point.x === x && point.y === y)) {
            freeCells.push({ x, y });
          }
        }
      }

      if (freeCells.length === 0) {
        return { x: -1, y: -1 };
      }

      const index = Math.min(
        freeCells.length - 1,
        Math.floor(this.random() * freeCells.length),
      );
      return freeCells[index];
    }

    snapshot() {
      return {
        snake: this.snake.map(copyPoint),
        food: copyPoint(this.food),
        enemies: this.enemies.map((enemy) => ({ ...enemy })),
        explosions: this.explosions.map((explosion) => ({ ...explosion })),
        direction: this.direction.name,
        status: this.status,
        score: this.score,
        bestScore: this.bestScore,
        moveInterval: this.moveInterval,
        gameTime: this.gameTime,
      };
    }
  }

  return { SnakeGame, CONFIG, DIRECTIONS, manhattanDistance };
});

(function mountSnakeArena() {
  if (typeof document === "undefined" || !globalThis.SnakeArena) {
    return;
  }

  const canvas = document.querySelector("#game-board");
  if (!canvas) {
    return;
  }

  const context = canvas.getContext("2d");
  const scoreElement = document.querySelector("#score");
  const bestScoreElement = document.querySelector("#best-score");
  const statusElement = document.querySelector("#game-status");
  const startButton = document.querySelector("#start-game");
  const pauseButton = document.querySelector("#pause-game");
  const restartButton = document.querySelector("#restart-game");
  const directionButtons = document.querySelectorAll("[data-direction]");
  const storageKey = "hee-snake-high-score";
  const { SnakeGame, CONFIG } = globalThis.SnakeArena;

  function readBestScore() {
    try {
      return Number.parseInt(localStorage.getItem(storageKey) ?? "0", 10) || 0;
    } catch {
      return 0;
    }
  }

  function storeBestScore(value) {
    try {
      localStorage.setItem(storageKey, String(value));
    } catch {
      // The game still works when browser storage is unavailable.
    }
  }

  const game = new SnakeGame({
    bestScore: readBestScore(),
    onBestScore: storeBestScore,
  });
  let animationFrameId = null;
  let previousFrameTime = null;

  function drawRoundedCell(point, color, inset = 2, radius = 5) {
    const cellSize = canvas.width / CONFIG.gridSize;
    const x = point.x * cellSize + inset;
    const y = point.y * cellSize + inset;
    const size = cellSize - inset * 2;
    context.fillStyle = color;
    context.beginPath();
    context.roundRect(x, y, size, size, radius);
    context.fill();
  }

  function renderGrid() {
    const cellSize = canvas.width / CONFIG.gridSize;
    context.strokeStyle = "#e8edf6";
    context.lineWidth = 1;

    for (let index = 1; index < CONFIG.gridSize; index += 1) {
      const offset = index * cellSize + 0.5;
      context.beginPath();
      context.moveTo(offset, 0);
      context.lineTo(offset, canvas.height);
      context.stroke();
      context.beginPath();
      context.moveTo(0, offset);
      context.lineTo(canvas.width, offset);
      context.stroke();
    }
  }

  function renderExplosion(explosion) {
    const cellSize = canvas.width / CONFIG.gridSize;
    context.fillStyle = "rgb(210 63 79 / 32%)";

    for (let y = -CONFIG.explosionRadius; y <= CONFIG.explosionRadius; y += 1) {
      for (let x = -CONFIG.explosionRadius; x <= CONFIG.explosionRadius; x += 1) {
        if (Math.abs(x) + Math.abs(y) <= CONFIG.explosionRadius) {
          context.fillRect(
            (explosion.x + x) * cellSize,
            (explosion.y + y) * cellSize,
            cellSize,
            cellSize,
          );
        }
      }
    }
  }

  function render() {
    const snapshot = game.snapshot();
    const cellSize = canvas.width / CONFIG.gridSize;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#f8fbff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    renderGrid();

    snapshot.explosions.forEach(renderExplosion);

    context.fillStyle = "#e64655";
    context.beginPath();
    context.arc(
      snapshot.food.x * cellSize + cellSize / 2,
      snapshot.food.y * cellSize + cellSize / 2,
      cellSize * 0.32,
      0,
      Math.PI * 2,
    );
    context.fill();

    snapshot.enemies.forEach((enemy) => {
      if (enemy.state === "active") {
        drawRoundedCell(enemy, "#7c4dcc", 3, 6);
      } else if (enemy.state === "warning") {
        drawRoundedCell(enemy, "#f0ad24", 2, 7);
      }
    });

    snapshot.snake.forEach((segment, index) => {
      drawRoundedCell(segment, index === 0 ? "#183f7a" : "#2f6fce", 1.5, 6);
    });

    scoreElement.textContent = String(snapshot.score);
    bestScoreElement.textContent = String(snapshot.bestScore);
    const labels = {
      ready: "시작 전",
      running: "진행 중",
      paused: "일시정지",
      gameover: "게임 오버",
    };
    statusElement.textContent = labels[snapshot.status];
    pauseButton.textContent = snapshot.status === "paused" ? "계속" : "일시정지";
  }

  function stopAnimationLoop() {
    if (animationFrameId !== null) {
      cancelAnimationFrame(animationFrameId);
      animationFrameId = null;
    }
    previousFrameTime = null;
  }

  function frame(currentTime) {
    if (previousFrameTime === null) {
      previousFrameTime = currentTime;
    }
    const delta = Math.min(250, currentTime - previousFrameTime);
    previousFrameTime = currentTime;
    game.advance(delta);
    render();

    if (game.status === "running") {
      animationFrameId = requestAnimationFrame(frame);
    } else {
      animationFrameId = null;
      previousFrameTime = null;
    }
  }

  function ensureAnimationLoop() {
    if (animationFrameId === null && game.status === "running") {
      animationFrameId = requestAnimationFrame(frame);
    }
  }

  function startGame() {
    game.start();
    ensureAnimationLoop();
    render();
  }

  function togglePause() {
    if (game.status === "running") {
      game.pause();
      stopAnimationLoop();
    } else if (game.status === "paused") {
      game.start();
      ensureAnimationLoop();
    }
    render();
  }

  function restartGame() {
    stopAnimationLoop();
    game.restart();
    game.start();
    ensureAnimationLoop();
    render();
  }

  function requestDirection(directionName) {
    if (game.status === "ready") {
      startGame();
    }
    game.setDirection(directionName);
  }

  const keyboardDirections = {
    ArrowUp: "up",
    w: "up",
    W: "up",
    ArrowDown: "down",
    s: "down",
    S: "down",
    ArrowLeft: "left",
    a: "left",
    A: "left",
    ArrowRight: "right",
    d: "right",
    D: "right",
  };

  document.addEventListener("keydown", (event) => {
    const directionName = keyboardDirections[event.key];
    if (!directionName) {
      return;
    }
    event.preventDefault();
    requestDirection(directionName);
  });

  directionButtons.forEach((button) => {
    button.addEventListener("click", () => {
      requestDirection(button.dataset.direction);
    });
  });

  startButton.addEventListener("click", startGame);
  pauseButton.addEventListener("click", togglePause);
  restartButton.addEventListener("click", restartGame);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && game.status === "running") {
      game.pause();
      stopAnimationLoop();
      render();
    }
  });

  globalThis.__snakeGame = game;
  render();
})();
