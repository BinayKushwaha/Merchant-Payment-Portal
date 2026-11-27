import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { ApplicationForm } from './application-form';
import { ApplicationApiService } from '../../../core/services/application-api.service';

describe('application wizard', () => {
  const api = {
    getDraft: vi.fn(),
    saveDraft: vi.fn(),
    submit: vi.fn(),
  };

  beforeEach(() => {
    vi.useFakeTimers();
    api.getDraft.mockReset().mockReturnValue(of({ business: {}, owner: {}, banking: {} }));
    api.saveDraft.mockReset().mockReturnValue(of({}));
    api.submit.mockReset().mockReturnValue(of({}));
    TestBed.configureTestingModule({
      imports: [ApplicationForm],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ id: 'draft-1' })) },
        },
        { provide: ApplicationApiService, useValue: api },
      ],
    });
  });

  afterEach(() => vi.useRealTimers());

  function completeForm(component: ApplicationForm): void {
    component.form.setValue({
      business: { legalName: 'Demo', registrationNumber: 'DEMO' },
      owner: {
        firstName: 'Demo',
        lastName: 'Owner',
        email: 'demo@example.test',
        phone: '5550100100',
        nationalId: 'DEMO1234',
      },
      banking: {
        bankName: 'Demo Bank',
        accountHolderName: 'Demo',
        accountNumber: '00001234',
        confirmAccountNumber: '00001234',
        routingNumber: '000123456',
      },
    });
  }

  it('debounces saves and keeps entries available when saving fails', () => {
    api.saveDraft.mockReturnValueOnce(throwError(() => new Error('Storage unavailable')));
    const component = TestBed.createComponent(ApplicationForm).componentInstance;
    component.form.controls.business.controls.legalName.setValue('Fictional');
    component.form.controls.business.controls.legalName.setValue('Fictional Bakery');
    vi.advanceTimersByTime(499);
    expect(api.saveDraft).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
    expect(component.saveStatus()).toBe('error');
    expect(component.form.controls.business.controls.legalName.value).toBe('Fictional Bakery');
    component.retrySave();
    expect(component.saveStatus()).toBe('saved');
    expect(api.saveDraft).toHaveBeenCalledTimes(2);
  });

  it('validates required fields and matching account numbers before advancing', () => {
    const component = TestBed.createComponent(ApplicationForm).componentInstance;
    component.next();
    expect(component.step()).toBe(0);
    component.form.controls.business.setValue({ legalName: 'Demo', registrationNumber: 'DEMO' });
    component.next();
    expect(component.step()).toBe(1);
    component.form.controls.owner.setValue({
      firstName: 'Demo',
      lastName: 'Owner',
      email: 'demo@example.test',
      phone: '5550100100',
      nationalId: 'DEMO1234',
    });
    component.next();
    component.form.controls.banking.setValue({
      bankName: 'Demo Bank',
      accountHolderName: 'Demo',
      accountNumber: '00001234',
      confirmAccountNumber: '00005678',
      routingNumber: '000123456',
    });
    component.next();
    expect(component.step()).toBe(2);
    component.form.controls.banking.controls.confirmAccountNumber.setValue('00001234');
    component.next();
    expect(component.step()).toBe(3);
  });

  it('saves successive snapshots in order when an earlier request is still in flight', () => {
    const first = new Subject<object>();
    api.saveDraft.mockReturnValueOnce(first).mockReturnValueOnce(of({}));
    const component = TestBed.createComponent(ApplicationForm).componentInstance;
    component.form.controls.business.controls.legalName.setValue('First');
    vi.advanceTimersByTime(500);
    component.form.controls.business.controls.legalName.setValue('Second');
    vi.advanceTimersByTime(500);
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
    first.next({});
    first.complete();
    expect(api.saveDraft).toHaveBeenCalledTimes(2);
    expect(api.saveDraft.mock.calls[1][1].business.legalName).toBe('Second');
    expect(component.saveStatus()).toBe('saved');
  });

  it('preserves the form and reports a saved draft when submission fails', () => {
    api.submit.mockReturnValueOnce(throwError(() => new Error('Submission unavailable')));
    const component = TestBed.createComponent(ApplicationForm).componentInstance;
    completeForm(component);
    component.submit();

    expect(component.saveStatus()).toBe('saved');
    expect(component.submitError()).toContain('Draft saved, but submission could not be confirmed');
    expect(component.form.enabled).toBe(true);
    expect(component.form.controls.business.controls.legalName.value).toBe('Demo');
    vi.advanceTimersByTime(500);
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
  });

  it('does not submit if the final save fails and keeps entries for retry', () => {
    api.saveDraft.mockReturnValueOnce(throwError(() => new Error('Storage unavailable')));
    const component = TestBed.createComponent(ApplicationForm).componentInstance;
    completeForm(component);
    component.submit();
    expect(api.submit).not.toHaveBeenCalled();
    expect(component.saveStatus()).toBe('error');
    expect(component.form.enabled).toBe(true);
    expect(component.form.controls.business.controls.legalName.value).toBe('Demo');
    component.retrySave();
    expect(component.saveStatus()).toBe('saved');
  });

  it('blocks navigation until an in-flight submission resolves', () => {
    const submission = new Subject<object>();
    api.submit.mockReturnValueOnce(submission);
    const component = TestBed.createComponent(ApplicationForm).componentInstance;
    completeForm(component);
    component.submit();
    expect(component.canLeave()).toBe(false);
    expect(component.submitError()).toContain('wait for submission');
    submission.error(new Error('Unavailable'));
    expect(component.form.enabled).toBe(true);
  });
});
