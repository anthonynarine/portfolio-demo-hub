## I. The ideas

1. What a container really is
2. Images, layers and the build cache
3. Docker on a Mac or Windows: the Linux VM and its limits

## II. Building images

4. Reading a Dockerfile line by line
5. Multi-stage builds
6. .dockerignore, image size, and keeping secrets out of images

## III. Running a system with Compose

7. The compose file as a map: services, ports, networks and DNS
8. Start-up order: depends_on, healthchecks and one-shot init containers
9. Volumes and bind mounts, and what down -v deletes
10. Secrets and environment variables
11. Layering compose files: development and production
12. A reverse proxy as the single front door

## IV. Case study: two copies side by side

13. Compose projects, names and port clashes
14. Adding outside systems: a fake device, a gateway, and mutual TLS

## V. Operating it

15. Debugging: logs, exec, inspect, stats, and "healthy but broken"
16. Resource limits and performance on a laptop

## VI. Leaving the laptop

17. Registries and building images in CI
18. From Compose to the cloud, and what regulated data adds

## Capstone

19. Rebuild the stack from scratch and prove it works
