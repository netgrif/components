import {fakeAsync, TestBed, tick} from '@angular/core/testing';
import {ConfigurationService} from '../../../configuration/configuration.service';
import {HttpClientTestingModule} from '@angular/common/http/testing';
import {MaterialModule} from '../../../material/material.module';
import {TaskViewService} from './task-view.service';
import {AuthenticationMethodService} from '../../../authentication/services/authentication-method.service';
import {TranslateLibModule} from '../../../translate/translate-lib.module';
import {TestConfigurationService} from '../../../utility/tests/test-config';
import {Observable, of} from 'rxjs';
import {TaskResourceService} from '../../../resources/engine-endpoint/task-resource.service';
import {SearchService} from '../../../search/search-service/search.service';
import {TestTaskBaseFilterProvider, TestTaskViewAllowedNetsFactory} from '../../../utility/tests/test-factory-methods';
import {AuthenticationService} from '../../../authentication/services/authentication/authentication.service';
import {MockAuthenticationService} from '../../../utility/tests/mocks/mock-authentication.service';
import {UserResourceService} from '../../../resources/engine-endpoint/user-resource.service';
import {MockUserResourceService} from '../../../utility/tests/mocks/mock-user-resource.service';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {Task} from '../../../resources/interface/task';
import {delay, tap} from 'rxjs/operators';
import {createMockTask} from '../../../utility/tests/utility/create-mock-task';
import {ElementaryPredicate} from '../../../search/models/predicate/elementary-predicate';
import {Query} from '../../../search/models/query/query';
import {Page} from '../../../resources/interface/page';
import {TaskPanelData} from '../../../panel/task-panel-data/task-panel-data';
import {SnackBarModule} from '../../../snack-bar/snack-bar.module';
import {MockAuthenticationMethodService} from '../../../utility/tests/mocks/mock-authentication-method-service';
import {NAE_BASE_FILTER} from '../../../search/models/base-filter-injection-token';
import {AllowedNetsService} from '../../../allowed-nets/services/allowed-nets.service';
import {AllowedNetsServiceFactory} from '../../../allowed-nets/services/factory/allowed-nets-service-factory';
import {PageLoadRequestContext} from '../../abstract/page-load-request-context';

describe('TaskViewService', () => {
    let service: TaskViewService;
    let taskService: MyResources;
    let searchService: SearchService;

    beforeEach(async () => {
        TestBed.configureTestingModule({
            imports: [
                HttpClientTestingModule,
                MaterialModule,
                TranslateLibModule,
                NoopAnimationsModule,
                SnackBarModule
            ],
            providers: [
                TaskViewService,
                {provide: TaskResourceService, useClass: MyResources},
                {provide: AuthenticationService, useClass: MockAuthenticationService},
                {provide: UserResourceService, useClass: MockUserResourceService},
                {provide: ConfigurationService, useClass: TestConfigurationService},
                SearchService,
                {
                    provide: NAE_BASE_FILTER,
                    useFactory: TestTaskBaseFilterProvider
                },
                {provide: AuthenticationMethodService, useClass: MockAuthenticationMethodService},
                {
                    provide: AllowedNetsService,
                    useFactory: TestTaskViewAllowedNetsFactory,
                    deps: [AllowedNetsServiceFactory]
                },
            ],
            declarations: []
        });
        service = TestBed.inject(TaskViewService);
        searchService = TestBed.inject(SearchService);
        taskService = TestBed.inject(TaskResourceService) as unknown as MyResources;
    });

    it('should be created', () => {
        expect(service).toBeTruthy();
    });

    // it('should load tasks', done => {
    //     taskService.setResponse(1000, [createMockTask('task')]);
    //     let c = 0;
    //     service.tasks$.subscribe(receivedTasks => {
    //         expect(receivedTasks).toBeTruthy();
    //         expect(Array.isArray(receivedTasks)).toBeTrue();
    //         if (c === 1) {
    //             expect(receivedTasks.length).toEqual(1);
    //             expect(receivedTasks[0].task.stringId).toEqual('task');
    //         }
    //         c++;
    //         done();
    //     });
    // });

    // NAE-968
    it('should process second filter change before first filter call returns', fakeAsync(() => {
        let tasks: Array<TaskPanelData>;
        console.log(service);
        service.tasks$.subscribe(receivedTasks => {
            tasks = receivedTasks;
        });

        let received1 = false;
        taskService.setResponse(3000, [createMockTask('mock')], () => {
            received1 = true;
        });

        let oldActiveFilter = searchService.activeFilter;
        searchService.addPredicate(new ElementaryPredicate(new Query('q1')));
        expect(oldActiveFilter !== searchService.activeFilter).toBeTrue();

        tick(400);
        expect(service.loading).toBeTrue();

        let received2 = false;
        taskService.setResponse(600, [createMockTask('mock1'), createMockTask('mock2')], () => {
            received2 = true;
        });

        oldActiveFilter = searchService.activeFilter;
        searchService.addPredicate(new ElementaryPredicate(new Query('q2')));
        expect(oldActiveFilter !== searchService.activeFilter).toBeTrue();

        tick(1000);
        expect(service.loading).toBeTrue();

        tick(5000);
        expect(service.loading).toBeFalse();
        expect(received1).toBeTrue();
        expect(received2).toBeTrue();
        expect(tasks).toBeTruthy();
        expect(Array.isArray(tasks)).toBeTrue();
        expect(tasks.length).toEqual(2);
        expect(tasks[0].task.stringId).toEqual('mock1');
        expect(tasks[1].task.stringId).toEqual('mock2');
    }));

    it('should keep the loaded task objects when the same tasks are received again', fakeAsync(() => {
        let tasks: Array<TaskPanelData>;
        service.tasks$.subscribe(receivedTasks => {
            tasks = receivedTasks;
        });

        taskService.setResponse(0, [createMockTask('mock')]);
        searchService.addPredicate(new ElementaryPredicate(new Query('q1')));
        tick(1000);
        expect(tasks.length).toEqual(1);

        const loaded = tasks[0];
        const loadedTask = loaded.task;
        const dataGroups = [];
        loaded.task.dataGroups = dataGroups;
        loaded.initiallyExpanded = true;

        // the mock endpoint ignores the paging, so the same task is received again
        const requestsBefore = taskService.requestCount;
        service.nextPage({start: 0, end: 1}, 1, new PageLoadRequestContext(
            searchService.activeFilter, {size: 50, totalElements: 1, totalPages: 1, number: 0}
        ));
        tick(1000);

        expect(taskService.requestCount).toBeGreaterThan(requestsBefore);
        expect(tasks.length).toEqual(1);
        expect(tasks[0]).toBe(loaded);
        expect(tasks[0].task).toBe(loadedTask);
        expect(tasks[0].task.dataGroups).toBe(dataGroups);
        expect(tasks[0].initiallyExpanded).toBeTrue();
    }));

    it('should not request the next page of the unpaged tasks of an anonymous user', fakeAsync(() => {
        let tasks: Array<TaskPanelData>;
        service.tasks$.subscribe(receivedTasks => {
            tasks = receivedTasks;
        });

        spyOn((service as any)._userService.user, 'isAnonymous').and.returnValue(true);
        taskService.setResponse(0, [createMockTask('mock')]);
        searchService.addPredicate(new ElementaryPredicate(new Query('q1')));
        tick(1000);
        expect(tasks.length).toEqual(1);

        const requestsBefore = taskService.requestCount;
        service.nextPage({start: 0, end: 1}, 1);
        tick(1000);

        // everything is returned with the first page, so the following one is answered without a request
        expect(taskService.requestCount).toEqual(requestsBefore);
        expect(tasks.length).toEqual(1);
        expect(service.pagination.number).toEqual(1);
    }));

    afterEach(() => {
        TestBed.resetTestingModule();
    });
});

class MyResources {

    private delay = 0;
    private result: Array<Task> = [];
    private callback: () => void = () => {
    };

    setResponse(_delay: number, tasks: Array<Task>, callback: () => void = () => {
    }) {
        this.delay = _delay;
        this.result = tasks;
        this.callback = callback;
    }

    public requestCount = 0;

    private returnResponse(): Observable<Page<Task>> {
        this.requestCount++;
        const callback = this.callback;
        const content = [...this.result];
        return of({
            content,
            pagination: {
                size: content.length,
                totalElements: content.length,
                totalPages: 1,
                number: 0
            }
        }).pipe(delay(this.delay),
            tap(() => {
                callback();
            })
        );
    }

    searchTask(): Observable<Page<Task>> {
        return this.returnResponse();
    }

    getTasks(): Observable<Page<Task>> {
        return this.returnResponse();
    }

    public getAllTasksByCases(caseIds: string[]): Observable<Page<Task>> {
        return this.returnResponse();
    }
}
